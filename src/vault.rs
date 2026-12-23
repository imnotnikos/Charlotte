//! Saved passwords and personal info, in one encrypted file.
//!
//! The master password goes through PBKDF2 with HMAC-SHA-256 to make a key, and AES-256-GCM encrypts with it. SHA-256
//! can't encrypt by itself. Windows' own cryptography does the work. Nothing that opens the file is ever stored.
use std::{
    path::PathBuf,
    time::{Duration, Instant},
};

use base64::prelude::*;
use serde::{Deserialize, Serialize};
use windows::{Win32::Security::Cryptography::*, core::Result};

use crate::{
    AnyResult,
    address::is_web,
    site,
    store::{Document, Store},
};

/// OWASP's advice for PBKDF2-HMAC-SHA256. Stored in the file, so it can go up later.
const ITERATIONS: u64 = 600_000;
const MIN_PASSWORD: usize = 10;
const TAG: usize = 16;
const LOCK_AFTER: Duration = Duration::from_secs(30 * 60);

/// What is on the disk. Everything but `iterations` is base64, and all of it is empty until there is a master password.
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Sealed {
    iterations: u64,
    salt: String,
    nonce: String,
    data: String,
}

impl Document for Sealed {
    fn check(&self) -> std::result::Result<(), String> {
        let size = |text: &str| BASE64_STANDARD.decode(text).map_or(0, |bytes| bytes.len());
        let good = (ITERATIONS..=100 * ITERATIONS).contains(&self.iterations)
            && size(&self.salt) == 16
            && size(&self.nonce) == 12
            && size(&self.data) >= TAG;
        if self.data.is_empty() || good { Ok(()) } else { Err("The password file is damaged.".into()) }
    }
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
pub struct Secrets {
    pub logins: Vec<Login>,
    pub people: Vec<Person>,
}

#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
#[serde(default)]
pub struct Login {
    pub id: u64,
    /// Scheme, host and port, such as `https://example.com`.
    pub site: String,
    pub user: String,
    pub password: String,
    pub note: String,
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
pub struct Person {
    pub id: u64,
    pub name: String,
    pub company: String,
    pub street: String,
    pub city: String,
    pub state: String,
    pub zip: String,
    pub country: String,
    pub phone: String,
    pub email: String,
}

/// The scheme, host and port of a web page.
pub fn origin(url: &str) -> Option<String> {
    let scheme = if url.get(..8)?.eq_ignore_ascii_case("https://") { "https" } else { "http" };
    let host = site(url).rsplit('@').next()?.to_ascii_lowercase();
    (is_web(url) && !host.is_empty()).then(|| format!("{scheme}://{host}"))
}

impl Login {
    /// Only the very same host counts, give or take `www.`, and never an https password on an http page.
    pub fn fits(&self, page: &str) -> bool {
        let Some(page) = origin(page) else { return false };
        let host = |url: &str| site(url).trim_start_matches("www.").to_string();
        host(&self.site) == host(&page) && (page.starts_with("https:") || !self.site.starts_with("https:"))
    }
}

struct Key([u8; 32]);

impl Drop for Key {
    fn drop(&mut self) {
        for byte in &mut self.0 {
            unsafe { std::ptr::write_volatile(byte, 0) }; // Or the compiler may leave this out.
        }
    }
}

impl Key {
    fn derive(password: &str, salt: &[u8], iterations: u64) -> Result<Self> {
        let mut key = Self([0; 32]);
        unsafe {
            BCryptDeriveKeyPBKDF2(
                BCRYPT_HMAC_SHA256_ALG_HANDLE,
                Some(password.as_bytes()),
                Some(salt),
                iterations,
                &mut key.0,
                0,
            )
            .ok()?;
        }
        Ok(key)
    }

    /// Encrypts, or decrypts and checks that nothing was changed.
    fn crypt(&self, encrypt: bool, nonce: &[u8], tag: &mut [u8; TAG], input: &[u8]) -> Result<Vec<u8>> {
        let mut nonce = nonce.to_vec();
        let info = BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO {
            cbSize: size_of::<BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO>() as u32,
            dwInfoVersion: BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO_VERSION,
            pbNonce: nonce.as_mut_ptr(),
            cbNonce: nonce.len() as u32,
            pbTag: tag.as_mut_ptr(),
            cbTag: TAG as u32,
            ..Default::default()
        };
        let (mut output, mut size) = (vec![0; input.len()], 0);
        let (info, mut key) = (Some(&raw const info as *const _), BCRYPT_KEY_HANDLE::default());
        unsafe {
            BCryptGenerateSymmetricKey(BCRYPT_AES_GCM_ALG_HANDLE, &mut key, None, &self.0, 0).ok()?;
            let run = if encrypt { BCryptEncrypt } else { BCryptDecrypt };
            let result = run(key, Some(input), info, None, Some(&mut output), &mut size, BCRYPT_FLAGS(0));
            let _ = BCryptDestroyKey(key);
            result.ok()?;
        }
        Ok(output)
    }
}

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    unsafe { BCryptGenRandom(None, &mut bytes, BCRYPT_USE_SYSTEM_PREFERRED_RNG).ok()? };
    Ok(bytes)
}

fn seal(key: &Key, old: &Sealed, secrets: &Secrets) -> AnyResult<Sealed> {
    let (nonce, mut tag) = (random::<12>()?, [0; TAG]);
    let mut data = key.crypt(true, &nonce, &mut tag, &serde_json::to_vec(secrets)?)?;
    data.extend(tag);
    Ok(Sealed { nonce: BASE64_STANDARD.encode(nonce), data: BASE64_STANDARD.encode(data), ..old.clone() })
}

fn unseal(key: &Key, sealed: &Sealed) -> AnyResult<Secrets> {
    let mut data = BASE64_STANDARD.decode(&sealed.data)?;
    let mut tag = data.split_off(data.len().checked_sub(TAG).ok_or("The password file is damaged.")?);
    let tag = tag.as_mut_slice().try_into()?;
    let nonce = BASE64_STANDARD.decode(&sealed.nonce)?;
    let text = key.crypt(false, &nonce, tag, &data).map_err(|_| "Wrong master password.")?;
    Ok(serde_json::from_slice(&text)?)
}

pub struct Vault {
    store: Store<Sealed>,
    key: Option<Key>,
    pub lock_at: Option<Instant>,
    /// The last master password was wrong.
    pub wrong: bool,
}

impl Vault {
    pub fn open(path: PathBuf) -> AnyResult<Self> {
        Ok(Self { store: Store::open(path)?, key: None, lock_at: None, wrong: false })
    }

    pub fn exists(&self) -> bool {
        !self.store.data.data.is_empty()
    }

    pub fn is_open(&self) -> bool {
        self.key.is_some()
    }

    pub fn lock(&mut self) {
        (self.key, self.lock_at) = (None, None);
    }

    fn keep(&mut self, key: Key) {
        (self.key, self.lock_at, self.wrong) = (Some(key), Some(Instant::now() + LOCK_AFTER), false);
    }

    /// Everything in the vault. Fails while it's locked.
    pub fn read(&mut self) -> AnyResult<Secrets> {
        self.store.refresh()?;
        let secrets = unseal(self.key.as_ref().ok_or("Your passwords are locked.")?, &self.store.data);
        if secrets.is_err() {
            self.lock(); // Another copy of Charlotte changed the master password.
        }
        secrets
    }

    pub fn unlock(&mut self, password: &str) -> AnyResult {
        self.store.refresh()?;
        let sealed = &self.store.data;
        let key = Key::derive(password, &BASE64_STANDARD.decode(&sealed.salt)?, sealed.iterations)?;
        self.wrong = true;
        unseal(&key, sealed)?;
        self.keep(key);
        Ok(())
    }

    /// Encrypts everything with a new master password.
    fn reseal(&mut self, password: &str, secrets: &Secrets) -> AnyResult {
        if password.chars().count() < MIN_PASSWORD {
            return Err(format!("Use at least {MIN_PASSWORD} characters.").into());
        }
        let salt = random::<16>()?;
        let key = Key::derive(password, &salt, ITERATIONS)?;
        let empty = Sealed { iterations: ITERATIONS, salt: BASE64_STANDARD.encode(salt), ..Default::default() };
        self.store.replace(self.store.revision, seal(&key, &empty, secrets)?)?;
        self.keep(key);
        Ok(())
    }

    pub fn create(&mut self, password: &str) -> AnyResult {
        self.store.refresh()?;
        if self.exists() {
            return Err("There already is a master password.".into());
        }
        self.reseal(password, &Secrets::default())
    }

    pub fn change_password(&mut self, old: &str, new: &str) -> AnyResult {
        self.unlock(old)?;
        let secrets = self.read()?;
        self.reseal(new, &secrets)
    }

    pub fn edit<T>(&mut self, change: impl FnOnce(&mut Secrets) -> AnyResult<T>) -> AnyResult<T> {
        let mut secrets = self.read()?;
        let result = change(&mut secrets)?;
        let key = self.key.as_ref().ok_or("Your passwords are locked.")?;
        let sealed = seal(key, &self.store.data, &secrets)?;
        self.store.replace(self.store.revision, sealed)?;
        self.lock_at = Some(Instant::now() + LOCK_AFTER);
        Ok(result)
    }

    pub fn erase(&mut self) -> AnyResult {
        self.lock();
        self.store.remove()
    }
}

impl Secrets {
    /// Adds a login, or replaces the one with the same id, or the same site and name.
    pub fn save_login(&mut self, mut login: Login) -> AnyResult {
        login.site = origin(&login.site).ok_or("Enter a web address.")?;
        let same = |l: &&mut Login| {
            if login.id > 0 { l.id == login.id } else { l.site == login.site && l.user == login.user }
        };
        let next = self.logins.iter().map(|l| l.id).max().unwrap_or(0) + 1;
        match self.logins.iter_mut().find(same) {
            Some(old) => {
                login.id = old.id;
                if login.password.is_empty() {
                    login.password = std::mem::take(&mut old.password);
                }
                *old = login;
            }
            None if login.password.is_empty() => return Err("Enter a password.".into()),
            None => self.logins.push(Login { id: next, ..login }),
        }
        Ok(())
    }

    pub fn save_person(&mut self, person: Person) {
        let next = self.people.iter().map(|p| p.id).max().unwrap_or(0) + 1;
        match self.people.iter_mut().find(|p| p.id == person.id) {
            Some(old) => *old = person,
            None => self.people.push(Person { id: next, ..person }),
        }
    }

    /// Adds the logins of a password file from Edge, Chrome or another browser. Returns how many were added, how many
    /// were there already, and how many aren't for websites. What is in the vault wins.
    pub fn import(&mut self, csv: &str) -> AnyResult<[usize; 3]> {
        let mut rows = parse_csv(csv.trim_start_matches('\u{feff}')).into_iter();
        let head = rows.next().unwrap_or_default();
        let column = |name: &str| head.iter().position(|h| h.trim().eq_ignore_ascii_case(name));
        let (Some(url), Some(user), Some(password)) = (column("url"), column("username"), column("password")) else {
            return Err("That isn't a password file. It needs the columns url, username and password.".into());
        };
        let note = column("note");
        let mut counts = [0; 3];
        for row in rows {
            let cell = |i: usize| row.get(i).cloned().unwrap_or_default();
            let (site, user, password) = (origin(&cell(url)), cell(user), cell(password));
            let Some(site) = site.filter(|_| !password.is_empty()) else {
                counts[2] += 1;
                continue;
            };
            if self.logins.iter().any(|l| l.site == site && l.user == user) {
                counts[1] += 1;
                continue;
            }
            let note = note.map(cell).unwrap_or_default();
            self.save_login(Login { id: 0, site, user, password, note })?;
            counts[0] += 1;
        }
        Ok(counts)
    }
}

/// Fields may be in quotes, and then hold commas, line breaks and doubled quotes.
fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let (mut rows, mut row, mut cell, mut quoted) = (Vec::new(), Vec::new(), String::new(), false);
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => cell.extend(chars.next()),
            '"' if quoted || cell.is_empty() => quoted = !quoted,
            ',' if !quoted => row.push(std::mem::take(&mut cell)),
            '\r' if !quoted && chars.peek() == Some(&'\n') => {}
            '\n' if !quoted => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            c => cell.push(c),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    rows.retain(|row| row.iter().any(|cell| !cell.is_empty()));
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn known_answers() {
        // RFC 7914, section 11, and the AES-256-GCM test cases 13 and 14 by McGrew and Viega.
        let key = Key::derive("passwd", b"salt", 1).unwrap();
        assert_eq!(hex(&key.0), "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc");
        let (zero, mut tag) = (Key([0; 32]), [0; TAG]);
        zero.crypt(true, &[0; 12], &mut tag, &[]).unwrap();
        assert_eq!(hex(&tag), "530f8afbc74536b9a963b4f1c4cb738b");
        let data = zero.crypt(true, &[0; 12], &mut tag, &[0; 16]).unwrap();
        assert_eq!(
            (hex(&data), hex(&tag)),
            ("cea7403d4d606b6e074ec5d3baf39d18".into(), "d0d1c8a799996bf0265b98b5d48ab919".into())
        );
    }

    #[test]
    fn keeps_secrets() {
        let dir = std::env::temp_dir().join(format!("charlotte-vault-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("vault.json");
        let mut vault = Vault::open(path.clone()).unwrap();
        assert!(!vault.exists() && vault.create("too short").is_err() && !vault.exists());
        vault.create("correct horse").unwrap();
        let login = || Login {
            site: "https://a.example/x".into(),
            user: "me".into(),
            password: "hunter2".into(),
            ..Default::default()
        };
        vault.edit(|s| s.save_login(login())).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("hunter2") && !text.contains("a.example") && !text.contains("horse"));

        // A new start is locked, and only the right password opens it.
        let mut again = Vault::open(path.clone()).unwrap();
        assert!(again.exists() && again.read().is_err() && again.edit(|_| Ok(())).is_err());
        assert!(again.unlock("wrong horse").is_err() && again.wrong && !again.is_open());
        again.unlock("correct horse").unwrap();
        assert_eq!(again.read().unwrap().logins[0].password, "hunter2");

        // After a change the old password is useless, also for a copy that was open.
        assert!(again.change_password("wrong horse", "battery staple").is_err());
        again.change_password("correct horse", "battery staple").unwrap();
        assert!(vault.read().is_err() && !vault.is_open() && vault.unlock("correct horse").is_err());
        vault.unlock("battery staple").unwrap();
        assert_eq!(vault.read().unwrap().logins.len(), 1);

        // Changed data is noticed.
        let mut sealed = vault.store.data.clone();
        let mut data = BASE64_STANDARD.decode(&sealed.data).unwrap();
        data[3] ^= 1;
        sealed.data = BASE64_STANDARD.encode(data);
        assert!(unseal(vault.key.as_ref().unwrap(), &sealed).is_err());

        vault.erase().unwrap();
        assert!(!path.exists() && !vault.exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn imports_and_matches() {
        let mut secrets = Secrets::default();
        let csv = "\u{feff}name,url,username,password,note\r\nA,https://www.a.example/login?x=1,me,\"p,\"\"q\"\"\r\nz\",hi\r\n\
                   App,android://x@y/,me,p,\r\nB,http://b.example:81/,,p,\r\nA,https://www.a.example/,me,other,\r\n";
        assert_eq!(secrets.import(csv).unwrap(), [2, 1, 1]);
        assert_eq!(secrets.import(csv).unwrap(), [0, 3, 1]);
        assert!(secrets.import("a,b\n1,2").is_err());
        let [a, b] = secrets.logins.as_slice() else { panic!() };
        assert_eq!(
            (a.site.as_str(), a.password.as_str(), a.note.as_str()),
            ("https://www.a.example", "p,\"q\"\r\nz", "hi")
        );
        assert!(a.fits("https://a.example/other") && a.fits("https://WWW.a.example"));
        for bad in [
            "http://www.a.example/",
            "https://login.a.example/",
            "https://a.example.evil.example/",
            "https://a.example:444/",
            "https://a.example@evil.example/",
            "about:blank",
        ] {
            assert!(!a.fits(bad), "{bad}");
        }
        assert!(b.fits("http://b.example:81/x") && b.fits("https://b.example:81/x"));
        // Editing without typing a password keeps the old one.
        secrets
            .save_login(Login { id: 1, site: "https://a.example".into(), user: "you".into(), ..Default::default() })
            .unwrap();
        assert_eq!((secrets.logins[0].user.as_str(), secrets.logins[0].password.len()), ("you", 8));
    }
}
