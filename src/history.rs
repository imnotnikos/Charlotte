//! The pages you visited, oldest first. One line of JSON each, so a visit only adds a line.
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};

use crate::{AnyResult, address::is_web, site};

/// A visit counts half as much after this many days.
const HALF_LIFE_DAYS: f64 = 14.0;
/// Longer ones aren't kept for the suggestions.
const MAX_ICON: usize = 16 * 1024;

/// When (milliseconds since 1970), address and title.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Visit(pub u64, pub String, pub String);

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64)
}

pub fn add(path: &Path, url: &str, title: &str) -> AnyResult {
    let line = serde_json::to_string(&Visit(now(), url.into(), title.into()))? + "\n";
    // One write, so two copies of Charlotte can't mix their lines.
    Ok(fs::OpenOptions::new().create(true).append(true).open(path)?.write_all(line.as_bytes())?)
}

pub fn read(path: &Path) -> Vec<Visit> {
    let text = fs::read(path).unwrap_or_default();
    // A line that was cut off by a crash is skipped.
    text.split(|b| *b == b'\n').filter_map(|line| serde_json::from_slice(line).ok()).collect()
}

pub fn keep(path: &Path, wanted: impl Fn(&Visit) -> bool) -> AnyResult {
    let old = read(path);
    let new: Vec<_> = old.iter().filter(|visit| wanted(visit)).collect();
    if new.len() == old.len() {
        return Ok(());
    }
    let lines = new.iter().map(|visit| Ok(serde_json::to_string(visit)? + "\n")).collect::<AnyResult<String>>()?;
    let temp = path.with_extension("tmp");
    fs::write(&temp, lines)?;
    Ok(fs::rename(&temp, path)?)
}

/// The moment before which visits are deleted, for a setting such as `90` days. `forever` has none, and `close` isn't
/// about time.
pub fn limit(setting: &str) -> Option<u64> {
    setting.parse::<u64>().ok().map(|days| now().saturating_sub(days * 24 * 3600 * 1000))
}

pub fn name(url: &str) -> &str {
    let host = site(url);
    host.strip_prefix("www.").unwrap_or(host)
}

/// The visited sites and the address to open for each, the most and most recently used first.
pub fn sites(visits: &[Visit], now: u64) -> Vec<(String, String)> {
    let mut found = HashMap::<&str, (f64, &str)>::new();
    for Visit(time, url, _) in visits.iter().filter(|visit| is_web(&visit.1)) {
        let days = now.saturating_sub(*time) as f64 / 86_400_000.0;
        let entry = found.entry(name(url)).or_default();
        *entry = (entry.0 + 0.5_f64.powf(days / HALF_LIFE_DAYS), url); // The newest visit is last.
    }
    let mut found: Vec<_> = found.into_iter().collect();
    found.sort_by(|a, b| b.1.0.total_cmp(&a.1.0).then(a.0.cmp(b.0)));
    let start = |url: &str| format!("{}://{}/", url.split("://").next().unwrap_or_default(), site(url));
    found.into_iter().map(|(host, (_, url))| (host.into(), start(url))).collect()
}

fn icon_file(host: &str) -> String {
    host.replace(|c: char| !c.is_ascii_alphanumeric() && c != '.' && c != '-', "_") + ".txt"
}

/// Keeps the icon of a site for the suggestions, as a `data:` address.
pub fn save_icon(folder: &Path, url: &str, icon: &str) -> AnyResult {
    if !is_web(url) || icon.is_empty() || icon.len() > MAX_ICON {
        return Ok(());
    }
    fs::create_dir_all(folder)?;
    Ok(fs::write(folder.join(icon_file(name(url))), icon)?)
}

pub fn icon(folder: &Path, host: &str) -> String {
    fs::read_to_string(folder.join(icon_file(host))).unwrap_or_default()
}

/// Deletes the icons of sites that are no longer in the history.
pub fn drop_icons(folder: &Path, visits: &[Visit]) -> AnyResult {
    let Ok(files) = fs::read_dir(folder) else { return Ok(()) };
    let known: HashSet<_> = visits.iter().map(|visit| icon_file(name(&visit.1))).collect();
    for file in files {
        let file = file?;
        if !file.file_name().to_str().is_some_and(|name| known.contains(name)) {
            fs::remove_file(file.path())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranks_sites() {
        const DAY: u64 = 86_400_000;
        let visit = |day: u64, url: &str| Visit(day * DAY, url.into(), String::new());
        let mut visits = vec![visit(0, "https://old.example/a"); 5];
        visits.extend([visit(88, "http://twice.example:81/x?y=1"), visit(89, "https://once.example/")]);
        visits.extend([visit(89, "https://www.twice.example:81/z"), visit(89, "file:///C:/x")]);
        let found = sites(&visits, 90 * DAY);
        let hosts: Vec<_> = found.iter().map(|(host, _)| host.as_str()).collect();
        assert_eq!(hosts, ["twice.example:81", "once.example", "old.example"]);
        assert_eq!(found[0].1, "https://www.twice.example:81/");
    }

    #[test]
    fn icons_go_with_the_history() {
        let folder = std::env::temp_dir().join(format!("charlotte-icons-{}", std::process::id()));
        save_icon(&folder, "https://www.a.example/x", "data:a").unwrap();
        save_icon(&folder, "http://b.example:80/", "data:b").unwrap();
        assert_eq!((icon(&folder, "a.example"), icon(&folder, "b.example:80")), ("data:a".into(), "data:b".into()));
        drop_icons(&folder, &[Visit(1, "https://a.example/".into(), String::new())]).unwrap();
        assert_eq!((icon(&folder, "a.example"), icon(&folder, "b.example:80")), ("data:a".into(), String::new()));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn adds_and_forgets() {
        let path = std::env::temp_dir().join(format!("charlotte-history-{}.jsonl", std::process::id()));
        fs::write(&path, "[1,\"https://old.example/\",\"Old\"]\n[2,\"cut of\n").unwrap();
        add(&path, "https://a.example/", "A \"quoted\"\ntitle").unwrap();
        assert_eq!(read(&path).len(), 2);
        keep(&path, |visit| visit.0 >= limit("180").unwrap()).unwrap();
        let left = read(&path);
        assert!(left.len() == 1 && left[0].2 == "A \"quoted\"\ntitle");
        keep(&path, |_| false).unwrap();
        assert!(read(&path).is_empty());
        fs::remove_file(path).unwrap();
    }
}
