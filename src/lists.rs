//! Downloads the filter lists, keeps them fresh, and turns them into a filter engine. Runs on its own thread.
use std::{
    fs,
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    sync::mpsc::Receiver,
    time::{Duration, SystemTime},
};

use adblock::{
    Engine, FilterSet,
    lists::ParseOptions,
    resources::{MimeType, PermissionMask, Resource, ResourceType},
};
use base64::{Engine as _, prelude::BASE64_STANDARD};

use crate::{AnyResult, net};

const MAX_AGE: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_LIST_BYTES: usize = 32 * 1024 * 1024;
const CHECK_EVERY: Duration = Duration::from_secs(60 * 60);
const RETRY_FIRST: Duration = Duration::from_secs(60);
/// Part of the name of the saved engine. Raise it when `build` changes.
const ENGINE_FILE: &str = concat!("engine-", env!("CARGO_PKG_VERSION"), "-1.dat");

/// May use the scriptlets that can change what a page receives.
const TRUSTED: PermissionMask = PermissionMask::from_bits(1);
const LISTS: [(&str, &str, bool); 6] = [
    ("easylist.txt", "https://easylist.to/easylist/easylist.txt", false),
    ("easyprivacy.txt", "https://easylist.to/easylist/easyprivacy.txt", false),
    ("ublock-ads.txt", "https://ublockorigin.github.io/uAssetsCDN/filters/filters.min.txt", true),
    ("ublock-privacy.txt", "https://ublockorigin.github.io/uAssetsCDN/filters/privacy.min.txt", true),
    ("ublock-unbreak.txt", "https://ublockorigin.github.io/uAssetsCDN/filters/unbreak.min.txt", true),
    ("ublock-quick-fixes.txt", "https://ublockorigin.github.io/uAssetsCDN/filters/quick-fixes.min.txt", true),
];

/// Sites that spread malware or steal passwords.
const DANGERS: [(&str, &str); 3] = [
    ("phishing.txt", "https://malware-filter.gitlab.io/malware-filter/phishing-filter.txt"),
    ("malware.txt", "https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt"),
    ("ublock-badware.txt", "https://ublockorigin.github.io/uAssetsCDN/filters/badware.min.txt"),
];

/// Hands over an engine as soon as there is one, and again after each update. A message on `now` updates at once.
pub fn keep_updated(dir: PathBuf, now: Receiver<()>, ready: impl Fn(Vec<u8>), warn: impl Fn(Vec<u64>)) {
    warn(dangers(&dir));
    let saved = dir.join(ENGINE_FILE);
    let mut have = false;
    if let Ok(engine) = fs::read(&saved) {
        ready(engine);
        have = true;
    }
    let mut force = false;
    loop {
        let changed = LISTS.iter().filter(|(name, url, _)| refresh(&dir, name, url, force));
        if DANGERS.iter().filter(|(name, url)| refresh(&dir, name, url, force)).count() > 0 {
            warn(dangers(&dir));
        }
        if (changed.count() > 0 || !have)
            && let Some(engine) = build(&dir)
        {
            let _ = save(&saved, &engine);
            ready(engine);
            have = true;
        }
        force = match now.recv_timeout(if have { CHECK_EVERY } else { RETRY_FIRST }) {
            Ok(()) => true,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => false,
            Err(_) => return,
        };
    }
}

/// Downloads a list if it's old. One that can't be downloaded stays as it is until the next try.
fn refresh(dir: &Path, name: &str, url: &str, force: bool) -> bool {
    let path = dir.join(name);
    (force || age(&path).is_none_or(|age| age > MAX_AGE)) && download(url, &path).is_ok()
}

/// The dangerous places as sorted numbers, because the names would take ten times the memory.
fn dangers(dir: &Path) -> Vec<u64> {
    let texts = DANGERS.iter().filter_map(|(name, _)| fs::read_to_string(dir.join(name)).ok());
    let mut all: Vec<_> =
        texts.flat_map(|text| text.lines().filter_map(danger).map(number).collect::<Vec<_>>()).collect();
    all.sort_unstable();
    all.dedup();
    all
}

/// The host, or the host and path, that a line warns about.
fn danger(line: &str) -> Option<&str> {
    let line = line.trim();
    let line = line.strip_prefix("0.0.0.0 ").or_else(|| line.strip_prefix("||")).unwrap_or(line);
    // Rules with other options are only about parts of a page, or about certain sites that load them.
    if line
        .split_once('$')
        .is_some_and(|(_, options)| !options.split(',').all(|o| ["all", "doc", "document"].contains(&o)))
    {
        return None;
    }
    let place = line.split(['^', '$']).next()?.trim_end_matches('/');
    // shortcut: rules with wildcards or for parts of a page are left out. Give them to the filter engine if they matter.
    let plain = place.contains('.') && !place.contains(['*', '#', '@', '!', ' ', '|', '=']);
    plain.then_some(place)
}

fn number(place: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    place.hash(&mut hasher);
    hasher.finish()
}

/// Whether the site of an address, a site above it, or this very page is on the list. Its port doesn't matter.
pub fn is_listed(dangers: &[u64], url: &str) -> bool {
    let Some((_, rest)) = url.split_once("://") else { return false };
    let place = rest.split(['?', '#']).next().unwrap_or_default().trim_end_matches('/');
    let (host, path) = place.split_once('/').unwrap_or((place, ""));
    let host = host.rsplit('@').next().unwrap_or_default().split(':').next().unwrap_or_default();
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    let has = |place: &str| dangers.binary_search(&number(place)).is_ok();
    let mut above = Some(host.as_str());
    while let Some(name) = above.filter(|name| name.contains('.')) {
        if has(name) {
            return true;
        }
        above = name.split_once('.').map(|(_, rest)| rest);
    }
    has(&format!("{host}/{path}"))
}

/// How long ago the oldest list was updated.
pub fn oldest(dir: &Path) -> Option<Duration> {
    LISTS.iter().filter_map(|(name, ..)| age(&dir.join(name))).max()
}

fn age(path: &Path) -> Option<Duration> {
    // A date in the future counts as new.
    Some(SystemTime::now().duration_since(fs::metadata(path).ok()?.modified().ok()?).unwrap_or_default())
}

fn save(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let temporary = path.with_extension(format!("{}.new", std::process::id()));
    fs::create_dir_all(path.parent().unwrap_or(path))?;
    fs::write(&temporary, bytes)?;
    fs::rename(temporary, path)
}

fn download(url: &str, path: &Path) -> AnyResult {
    let bytes = net::get_up_to(url, MAX_LIST_BYTES)?.bytes;
    // Hotel Wi-Fi answers everything with its own sign-in page.
    if bytes.len() < 1000 || bytes.len() >= MAX_LIST_BYTES || !matches!(bytes[0], b'!' | b'[' | b'#') {
        return Err("That isn't a filter list.".into());
    }
    Ok(save(path, &bytes)?)
}

fn build(dir: &Path) -> Option<Vec<u8>> {
    let mut set = FilterSet::new(false);
    let mut any = false;
    for (name, _, trusted) in LISTS {
        if let Ok(text) = fs::read_to_string(dir.join(name)) {
            let permissions = if trusted { TRUSTED } else { PermissionMask::default() };
            set.add_filter_list(for_this_browser(&text), ParseOptions { permissions, ..ParseOptions::default() });
            any = true;
        }
    }
    any.then(|| Engine::new_with_filter_set(set).serialize())
}

/// Keeps the parts of a list meant for Chromium browsers. Lists mark the others with `!#if`, `!#else` and `!#endif`.
fn for_this_browser(text: &str) -> String {
    let holds = |condition: &str| {
        condition.split("||").any(|any| {
            any.split("&&").all(|name| {
                let name = name.trim().trim_matches(['(', ')']);
                let (not, name) = name.strip_prefix('!').map_or((false, name), |name| (true, name));
                matches!(name, "env_chromium" | "ext_ublock" | "cap_user_stylesheet" | "true") != not
            })
        })
    };
    let mut kept = String::with_capacity(text.len());
    let mut levels: Vec<bool> = Vec::new();
    for line in text.lines() {
        if let Some(condition) = line.strip_prefix("!#if ") {
            levels.push(holds(condition));
        } else if line.starts_with("!#else") {
            if let Some(level) = levels.last_mut() {
                *level = !*level;
            }
        } else if line.starts_with("!#endif") {
            levels.pop();
        } else if levels.iter().all(|on| *on) {
            kept.push_str(line);
            kept.push('\n');
        }
    }
    kept
}

/// Harmless stand-ins for blocked files, and the scripts that lists can call.
pub fn resources() -> Vec<Resource> {
    let file = |name: &str, alias: &str, mime: MimeType, content: &str| Resource {
        name: name.into(),
        aliases: vec![alias.into()],
        kind: ResourceType::Mime(mime),
        content: content.into(),
        dependencies: Vec::new(),
        permission: PermissionMask::default(),
    };
    let mut all = vec![
        file("noop.js", "noopjs", MimeType::ApplicationJavascript, "KCgpPT57fSkoKQ=="),
        file("noop.txt", "nooptext", MimeType::TextPlain, ""),
        file("noop.html", "noopframe", MimeType::TextHtml, "PCFkb2N0eXBlIGh0bWw+"),
        file(
            "1x1.gif",
            "1x1-transparent.gif",
            MimeType::ImageGif,
            "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
        ),
    ];
    for part in include_str!("scriptlets.js").split("//# ").skip(1) {
        let (names, code) = part.split_once('\n').unwrap_or_default();
        let mut names: Vec<_> = names.split_whitespace().collect();
        let trusted = names.pop_if(|name| *name == "trusted").is_some();
        all.push(Resource {
            name: format!("{}.js", names[0]),
            aliases: names[1..].iter().map(|name| format!("{name}.js")).collect(),
            kind: ResourceType::Mime(MimeType::ApplicationJavascript),
            content: BASE64_STANDARD.encode(code.trim()),
            dependencies: if names[0] == "helpers" { Vec::new() } else { vec!["helpers.js".into()] },
            permission: if trusted { TRUSTED } else { PermissionMask::default() },
        });
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conditions() {
        let list = "a\n!#if env_firefox\nb\n!#else\nc\n!#if !env_mobile && env_chromium\nd\n!#endif\n!#endif\n\
                    !#if env_safari || ext_ublock\ne\n!#endif\nf";
        assert_eq!(for_this_browser(list), "a\nc\nd\ne\nf\n");
    }

    #[test]
    fn dangerous_places() {
        let lines = [
            "! evil",
            "0.0.0.0 bad.example",
            "||shared.example/a/Page^$all",
            "/regex/",
            "||wild*.example^",
            "9.8.7.6",
            "||ok.example^$xhr,domain=a.example",
        ];
        let mut list: Vec<_> = lines.into_iter().filter_map(danger).map(number).collect();
        list.sort_unstable();
        assert_eq!(list.len(), 3);
        for url in [
            "https://bad.example",
            "http://a.b.bad.example/x?y",
            "https://BAD.example:81/",
            "https://me@bad.example/",
            "https://bad.example./",
            "http://9.8.7.6:80/bin",
            "https://shared.example:444/a/Page/?q#h",
        ] {
            assert!(is_listed(&list, url), "{url}");
        }
        for url in [
            "https://notbad.example/",
            "https://shared.example/a",
            "https://example/",
            "https://ok.example/?bad.example",
            "",
        ] {
            assert!(!is_listed(&list, url), "{url}");
        }
    }

    #[test]
    fn scriptlets_need_trust() {
        let rules = "a.example##+js(set, ads, false)\na.example##+js(trusted-rpfr, x, y)\n";
        let script = |permissions| {
            let mut set = FilterSet::new(false);
            set.add_filter_list(rules.into(), ParseOptions { permissions, ..ParseOptions::default() });
            let mut engine = Engine::new_with_filter_set(set);
            engine.use_resources(resources());
            engine.url_cosmetic_resources("https://a.example/").injected_script
        };
        assert!(script(PermissionMask::default()).contains("setConstant(\"ads\", \"false\")"));
        assert!(!script(PermissionMask::default()).contains("replaceFetch(\"x\""));
        assert!(script(TRUSTED).contains("replaceFetch(\"x\", \"y\")"));
    }
}
