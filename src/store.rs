//! Small versioned JSON files that survive crashes, damage and a second running copy of the browser.
use std::{fs, io, path::PathBuf, time::SystemTime};

use serde::{Deserialize, Serialize, de::DeserializeOwned};

use crate::AnyResult;

/// Raise this when a stored format changes, and convert older files in `load`.
const VERSION: u32 = 1;

pub trait Document: Serialize + DeserializeOwned + Default + Clone {
    /// Rejects data that must never be saved, whichever part of the app it came from.
    fn check(&self) -> Result<(), String>;
}

/// The revision goes up with every save, which shows when someone is editing an outdated copy.
#[derive(Serialize, Deserialize)]
struct File<T> {
    version: u32,
    revision: u64,
    data: T,
}

pub struct Store<T> {
    path: PathBuf,
    pub revision: u64,
    pub data: T,
}

impl<T: Document> Store<T> {
    pub fn open(path: PathBuf) -> AnyResult<Self> {
        let mut store = Self { path, revision: 0, data: T::default() };
        store.refresh()?;
        Ok(store)
    }

    /// Picks up changes saved by another running copy.
    pub fn refresh(&mut self) -> AnyResult {
        let text = match fs::read_to_string(&self.path) {
            Ok(text) => text,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(error) if error.kind() == io::ErrorKind::InvalidData => return self.set_aside(),
            Err(error) => return Err(format!("Can't read {}: {error}", self.path.display()).into()),
        };
        #[derive(Deserialize)]
        struct Version {
            version: u32,
        }
        match serde_json::from_str::<Version>(&text) {
            Ok(file) if file.version > VERSION => {
                Err(format!("{} was saved by a newer version of Charlotte.", self.path.display()).into())
            }
            Ok(_) => match serde_json::from_str::<File<T>>(&text) {
                Ok(file) if file.data.check().is_ok() => {
                    self.revision = file.revision;
                    self.data = file.data;
                    Ok(())
                }
                _ => self.set_aside(),
            },
            Err(_) => self.set_aside(),
        }
    }

    /// Keeps a damaged file under another name, so the next save doesn't wipe out what's left of it.
    fn set_aside(&mut self) -> AnyResult {
        let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH)?.as_secs();
        fs::rename(&self.path, self.path.with_extension(format!("damaged-{now}.json")))?;
        Ok(())
    }

    /// Replaces everything, unless the data changed since the caller read `revision`.
    pub fn replace(&mut self, revision: u64, data: T) -> AnyResult {
        self.refresh()?;
        if revision != self.revision {
            return Err("This was changed somewhere else, so your last change wasn't saved. Please try again.".into());
        }
        self.save(data)
    }

    pub fn edit(&mut self, change: impl FnOnce(&mut T)) -> AnyResult {
        self.refresh()?;
        let mut data = self.data.clone();
        change(&mut data);
        self.save(data)
    }

    /// Deletes the file.
    pub fn remove(&mut self) -> AnyResult {
        fs::remove_file(&self.path)?;
        (self.revision, self.data) = (0, T::default());
        Ok(())
    }

    fn save(&mut self, data: T) -> AnyResult {
        data.check()?;
        let file = File { version: VERSION, revision: self.revision + 1, data };
        // Replacing the file in one step means a crash can't leave it half written.
        let temp = self.path.with_extension("tmp");
        fs::write(&temp, serde_json::to_string_pretty(&file)?)?;
        fs::rename(&temp, &self.path)?;
        self.revision = file.revision;
        self.data = file.data;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
    struct Words(Vec<String>);
    impl Document for Words {
        fn check(&self) -> Result<(), String> {
            if self.0.iter().any(|w| w == "bad") { Err("bad word".into()) } else { Ok(()) }
        }
    }

    #[test]
    fn saves_safely() {
        let dir = std::env::temp_dir().join(format!("charlotte-store-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("words.json");
        let open = || Store::<Words>::open(path.clone());

        let mut first = open().unwrap();
        first.edit(|w| w.0.push("one".into())).unwrap();
        let mut second = open().unwrap();
        second.edit(|w| w.0.push("two".into())).unwrap();

        // The first copy is behind: replacing is refused, editing builds on the newer data.
        assert!(first.replace(1, Words(vec!["lost".into()])).is_err());
        first.edit(|w| w.0.push("three".into())).unwrap();
        assert_eq!(open().unwrap().data.0, ["one", "two", "three"]);

        assert!(first.edit(|w| w.0.push("bad".into())).is_err());
        assert_eq!(open().unwrap().data.0.len(), 3);

        let newer = fs::read_to_string(&path).unwrap().replace("\"version\": 1", "\"version\": 99");
        fs::write(&path, &newer).unwrap();
        assert!(open().is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), newer);

        fs::write(&path, "not json").unwrap();
        assert_eq!(open().unwrap().data, Words::default());
        let kept = fs::read_dir(&dir).unwrap().filter_map(|f| fs::read_to_string(f.unwrap().path()).ok());
        assert!(kept.into_iter().any(|text| text == "not json"));
        fs::remove_dir_all(dir).unwrap();
    }
}
