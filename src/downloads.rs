//! Downloads: whether to trust where they come from, and the check that each file has to pass before it's handed over.
//!
//! The engine saves a file in a hidden folder next to where the user wants it, under its real name, so SmartScreen and the
//! virus scanner judge it as what it is. Only a file that passed the check moves to its place.
use std::{
    cell::{Cell, RefCell},
    collections::HashSet,
    fs,
    io::Read,
    net::IpAddr,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    rc::Rc,
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tao::{event_loop::EventLoopProxy, platform::windows::WindowExtWindows};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    Win32::Foundation::HWND,
    core::{BOOL, HSTRING, Interface, PWSTR},
};
use wry::WebViewExtWindows;

use crate::{AnyResult, Browser, Msg, Ui, address::is_web, history, native, send, site, store::Document};

/// Finished downloads that stay listed.
const MAX_KEPT: usize = 100;
/// Followed by a number. Holds a file that isn't checked yet.
const FOLDER: &str = "charlotte-download-";
/// Files that can take over a PC when opened. The first group can carry a signature, which tells who made them.
const PROGRAMS: [&str; 8] = ["exe", "msi", "msix", "appx", "com", "scr", "cpl", "dll"];
const SCRIPTS: [&str; 16] =
    ["bat", "cmd", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "lnk", "pif", "reg", "jar", "msc", "url"];

/// A finished download, as it's saved.
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Record {
    /// When it finished, in milliseconds since 1970.
    pub id: u64,
    pub path: PathBuf,
    pub from: String,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Downloads {
    /// The newest is last.
    pub done: Vec<Record>,
    /// Folders to delete if Charlotte doesn't get to it, such as after a crash.
    pub unfinished: Vec<PathBuf>,
}

impl Document for Downloads {
    fn check(&self) -> std::result::Result<(), String> {
        if self.unfinished.iter().all(|folder| is_ours(folder)) { Ok(()) } else { Err("not a download folder".into()) }
    }
}

impl Downloads {
    pub fn add(&mut self, record: Record) {
        self.done.push(record);
        self.done.drain(..self.done.len().saturating_sub(MAX_KEPT));
    }
}

/// SmartScreen judges these, and asks in the engine's own list if it doesn't know one.
fn is_program(path: &Path) -> bool {
    let ending = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    PROGRAMS.contains(&ending.as_str())
}

fn is_ours(folder: &Path) -> bool {
    folder.is_absolute() && folder.file_name().and_then(|name| name.to_str()).is_some_and(|n| n.starts_with(FOLDER))
}

/// News about a download.
pub enum Event {
    /// Where the user wants it, or nowhere.
    Place(std::result::Result<Option<PathBuf>, String>),
    /// More has arrived, or it stopped.
    Moved,
    /// A program is complete, but the engine may still be waiting for something.
    Arrived,
    Checked(Verdict),
}

pub enum Stage {
    /// From an unsafe place. Waits for the user to insist.
    Blocked(String),
    /// The user is choosing a place for it.
    Asking,
    Running,
    Paused,
    Checking,
    /// SmartScreen doesn't know this program or calls it dangerous. Only the engine's own list can answer it.
    Unknown,
    /// It arrived, but something about it is odd. Waits for the user.
    Suspicious(String),
    /// What went wrong, and whether it can go on from there.
    Failed(String, bool),
}

pub struct Download {
    pub id: u64,
    /// The tab it came from, unless it's Charlotte's own.
    pub tab: Option<u32>,
    pub url: String,
    pub name: String,
    pub from: String,
    pub stage: Stage,
    pub operation: ICoreWebView2DownloadOperation,
    /// From before a lost connection. Letting go of them would cut off the news from the current one.
    pub earlier: Vec<ICoreWebView2DownloadOperation>,
    /// The engine waits with the file until it knows where to put it.
    pub waiting: Option<(ICoreWebView2DownloadStartingEventArgs, ICoreWebView2Deferral)>,
    pub folder: PathBuf,
    pub target: PathBuf,
    pub received: i64,
    /// 0 if the site doesn't say.
    pub total: i64,
    /// Bytes per second.
    pub speed: f64,
    pub measured: Instant,
    /// The user has answered SmartScreen about it.
    pub vouched: bool,
}

/// Downloads that the engine has just announced, with the tab they came from. `None` is the Home Tab.
pub type Starting = Rc<RefCell<Vec<(Option<u32>, ICoreWebView2DownloadStartingEventArgs, ICoreWebView2Deferral)>>>;

/// Takes over the downloads of a page from the engine. Its own list stays closed, unless `asked` allows it once.
pub fn connect(
    core: &ICoreWebView2,
    tab: Option<u32>,
    starting: &Starting,
    asked: &Rc<Cell<bool>>,
    tell: impl Fn() + 'static,
) -> AnyResult {
    let (starting, asked) = (starting.clone(), asked.clone());
    let opened = IsDefaultDownloadDialogOpenChangedEventHandler::create(Box::new(move |core, _| {
        let Some(core) = core else { return Ok(()) };
        let (core, mut open) = (core.cast::<ICoreWebView2_9>()?, BOOL::default());
        unsafe { core.IsDefaultDownloadDialogOpen(&mut open)? };
        if open.as_bool() && !asked.take() { unsafe { core.CloseDefaultDownloadDialog() } } else { Ok(()) }
    }));
    unsafe {
        core.cast::<ICoreWebView2_9>()?.add_IsDefaultDownloadDialogOpenChanged(&opened, &mut Default::default())?;
    }
    let handler = DownloadStartingEventHandler::create(Box::new(move |_, args| {
        if let Some(args) = args {
            unsafe {
                args.SetHandled(!is_program(Path::new(&text(|p| args.ResultFilePath(p))?)))?;
                let deferral = args.GetDeferral()?;
                starting.borrow_mut().push((tab, args, deferral));
            }
            tell();
        }
        Ok(())
    }));
    unsafe { core.cast::<ICoreWebView2_4>()?.add_DownloadStarting(&handler, &mut Default::default())? };
    Ok(())
}

fn text(get: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> windows::core::Result<String> {
    let mut text = PWSTR::null();
    get(&mut text)?;
    Ok(take_pwstr(text))
}

impl Download {
    /// Tells the engine where to put the file, which lets it go on.
    pub fn save_to(&mut self, target: PathBuf) -> AnyResult {
        let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else { return Err("no name".into()) };
        self.folder = parent.join(format!("{FOLDER}{}", self.id));
        fs::create_dir(&self.folder)?;
        native::hide_file(&self.folder);
        self.name = name.to_string_lossy().into();
        if let Some((args, deferral)) = self.waiting.take() {
            unsafe {
                args.SetResultFilePath(&HSTRING::from(self.folder.join(name).as_path()))?;
                deferral.Complete()?;
            }
        }
        self.target = target;
        (self.stage, self.measured) = (Stage::Running, Instant::now());
        Ok(())
    }

    /// Stops it, wherever it is, and deletes what has arrived.
    pub fn drop_file(&mut self) {
        unsafe {
            let _ = match self.waiting.take() {
                Some((args, deferral)) => args.SetCancel(true).and_then(|()| deferral.Complete()),
                None => self.operation.Cancel(),
            };
        }
        self.clean();
    }

    /// Deletes the folder. It fails while the engine still holds the file, and then `unfinished` remembers it.
    pub fn clean(&self) {
        if is_ours(&self.folder) {
            let _ = fs::remove_dir_all(&self.folder);
        }
    }

    pub fn file(&self) -> PathBuf {
        self.folder.join(self.target.file_name().unwrap_or_default())
    }

    /// Reads how far it is.
    pub fn measure(&mut self) -> AnyResult {
        let (mut received, mut total) = (0, 0);
        unsafe {
            self.operation.BytesReceived(&mut received)?;
            self.operation.TotalBytesToReceive(&mut total)?;
        }
        let time = self.measured.elapsed().as_secs_f64();
        if time > 0.5 {
            let now = (received - self.received).max(0) as f64 / time;
            self.speed = if self.speed == 0.0 { now } else { self.speed * 0.7 + now * 0.3 };
            (self.received, self.measured) = (received, Instant::now());
        }
        self.total = total.max(0);
        Ok(())
    }

    /// Whether closing Charlotte now would lose something the user wants.
    pub fn matters(&self) -> bool {
        !matches!(self.stage, Stage::Blocked(_) | Stage::Failed(..))
    }

    /// What the toolbar shows: how far it is (from 0 to 1), a line of text, and buttons as command, symbol and label.
    pub fn row(&self) -> Value {
        let part = if self.total > 0 { self.received as f64 / self.total as f64 } else { 0.0 };
        let far = if self.total > 0 {
            format!("{} of {}", size(self.received as u64), size(self.total as u64))
        } else {
            size(self.received as u64)
        };
        let (line, buttons, bar, bad) = match &self.stage {
            Stage::Blocked(why) => (
                format!("Blocked. {why}"),
                json!([["drop", "", "Don't download"], ["keep", "", "Download anyway"]]),
                false,
                true,
            ),
            Stage::Asking => ("Choose where to save it".into(), json!([["drop", "x", "Cancel"]]), false, false),
            Stage::Running => {
                let left = if self.total > 0 && self.speed > 1.0 {
                    format!(", {}", left((self.total - self.received) as f64 / self.speed))
                } else {
                    String::new()
                };
                let line = format!("{far}, {}/s{left}", size(self.speed as u64));
                (line, json!([["pause", "pause", "Pause"], ["drop", "x", "Cancel"]]), true, false)
            }
            Stage::Paused => {
                (format!("Paused, {far}"), json!([["resume", "play", "Resume"], ["drop", "x", "Cancel"]]), true, false)
            }
            Stage::Checking => ("Checking the file...".into(), json!([]), false, false),
            Stage::Unknown => (
                "SmartScreen doesn't know this program, or calls it dangerous.".into(),
                json!([["drop", "", "Delete"], ["warning", "", "See the warning"]]),
                false,
                true,
            ),
            Stage::Suspicious(why) => {
                (why.clone(), json!([["drop", "", "Delete"], ["keep", "", "Keep anyway"]]), false, true)
            }
            Stage::Failed(why, again) => {
                let mut buttons = vec![json!(["drop", "x", "Remove from the list"])];
                if *again {
                    buttons.insert(0, json!(["resume", "reload", "Try again"]));
                }
                (why.clone(), json!(buttons), false, true)
            }
        };
        json!({ "id": self.id, "name": self.name, "line": line, "from": self.from, "part": bar.then_some(part), "bad": bad, "buttons": buttons })
    }
}

impl Record {
    pub fn row(&self) -> Value {
        let name = self.path.file_name().unwrap_or_default().to_string_lossy();
        let there = self.path.exists();
        let line = if there { format!("{}, checked", size(self.size)) } else { "Moved or deleted".into() };
        let mut buttons = vec![["forget", "x", "Remove from the list. The file stays."]];
        if there {
            buttons.insert(0, ["folder", "folder", "Show in folder"]);
        }
        json!({ "id": self.id, "name": name, "line": line, "from": self.from, "part": null, "bad": false, "buttons": buttons, "open": there })
    }
}

/// Why a download from this address shouldn't be trusted, if there is a reason. `page` is where the user started it.
fn risk(
    url: &str,
    page: &str,
    bad_certificates: &HashSet<String>,
    is_dangerous: impl Fn(&str) -> bool,
) -> Option<String> {
    // Pages make such files themselves, so the page is what counts.
    let url = url.strip_prefix("blob:").unwrap_or(url);
    let from = if is_web(url) { url } else { page };
    if is_dangerous(from) || is_dangerous(page) {
        return Some(format!("{} is on a list of dangerous sites.", site(from)));
    }
    if [from, page].iter().any(|url| bad_certificates.contains(site(url))) {
        return Some(format!("The certificate of {} is wrong, so it could be someone else.", site(from)));
    }
    let open =
        [from, page].into_iter().find(|url| url.to_ascii_lowercase().starts_with("http://") && !is_near(site(url)))?;
    Some(format!("The connection to {} isn't encrypted, so the file could have been changed on its way.", site(open)))
}

/// This computer, or one in the same home or office network.
fn is_near(host: &str) -> bool {
    let name = if host.starts_with('[') { host } else { host.split(':').next().unwrap_or(host) };
    match host.split(']').next().unwrap_or(host).trim_start_matches('[').parse().or_else(|_| name.parse::<IpAddr>()) {
        Ok(IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        Ok(IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
        Err(_) => name == "localhost" || name.ends_with(".localhost"),
    }
}

#[derive(Debug, PartialEq)]
pub enum Verdict {
    Fine,
    /// The user should decide.
    Suspicious(String),
    Broken(String),
}

/// Looks at a file that has arrived. It reads the file, so call it from its own thread. The engine has already had it
/// scanned for viruses and marked it as coming from the internet.
fn check(path: &Path, total: i64, vouched: bool) -> Verdict {
    let mut start = [0; 2];
    let length = match fs::File::open(path).and_then(|mut file| {
        let length = file.metadata()?.len();
        file.read_exact(&mut start[..length.min(2) as usize])?;
        Ok(length)
    }) {
        Ok(length) => length,
        // Virus scanners take the file away, or don't let anyone read it.
        Err(error) => {
            return Verdict::Broken(format!("The file can't be read. A virus scanner may have removed it. ({error})"));
        }
    };
    if total > 0 && length != total as u64 {
        return Verdict::Broken(format!("Only {} of {} arrived.", size(length), size(total as u64)));
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    match suspicion(&name, start == *b"MZ", || vouched || native::is_signed(path)) {
        Some(why) => Verdict::Suspicious(why),
        None => Verdict::Fine,
    }
}

/// What is odd about a file, from its name and whether it's a Windows program inside.
fn suspicion(name: &str, is_program: bool, is_signed: impl Fn() -> bool) -> Option<String> {
    // Letters that turn the writing direction around can make "exe.pdf" out of "fdp.exe".
    if name.chars().any(|c| matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{200e}' | '\u{200f}')) {
        return Some("The name has hidden characters that make it look like another kind of file.".into());
    }
    let lower = name.to_lowercase();
    let mut parts = lower.trim_end_matches(['.', ' ']).rsplit('.');
    let ending = parts.next().filter(|_| lower.contains('.')).unwrap_or_default();
    let before = parts.next().filter(|_| parts.next().is_some()).unwrap_or_default();
    let (program, script) = (PROGRAMS.contains(&ending), SCRIPTS.contains(&ending));
    if (program || script) && ["pdf", "doc", "docx", "xls", "xlsx", "jpg", "png", "mp4", "txt", "zip"].contains(&before)
    {
        return Some(format!("This is a program that pretends to be a {} file.", before.to_uppercase()));
    }
    if is_program && !program && !["sys", "ocx", "drv", "efi", "node", "pyd"].contains(&ending) {
        return Some("This is a program, but its name says something else.".into());
    }
    if script {
        return Some(format!(
            "A {} file can change your PC when you open it. Keep it only if you know who made it.",
            ending.to_uppercase()
        ));
    }
    (program && !is_signed()).then(|| "Nobody has signed this program, so there's no telling who made it.".into())
}

/// What to say about a download that stopped, and whether to offer another try.
fn failure(reason: COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON) -> &'static str {
    match reason {
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_MALICIOUS => "Deleted, because it contains a virus.",
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_BLOCKED_BY_POLICY
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_SECURITY_CHECK_FAILED => "Windows blocked it as dangerous.",
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_NO_SPACE => "There isn't enough space on the disk.",
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_ACCESS_DENIED => "Charlotte may not save files in that folder.",
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_TOO_SHORT
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_HASH_MISMATCH
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_CONTENT_LENGTH_MISMATCH => "The file arrived damaged.",
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_UNAUTHORIZED
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_FORBIDDEN => "The site doesn't let you have this file.",
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_CERTIFICATE_PROBLEM => "The site's certificate is wrong.",
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_BAD_CONTENT => "The site no longer has this file.",
        _ => "The connection was lost.",
    }
}

fn size(bytes: u64) -> String {
    let mut amount = bytes as f64;
    for unit in ["bytes", "KB", "MB", "GB"] {
        if amount < 1000.0 {
            return if amount < 10.0 && unit != "bytes" {
                format!("{amount:.1} {unit}")
            } else {
                format!("{amount:.0} {unit}")
            };
        }
        amount /= 1024.0;
    }
    format!("{amount:.1} TB")
}

fn left(seconds: f64) -> String {
    match seconds as u64 {
        s @ 0..60 => format!("{} s left", s.max(1)),
        s @ 60..5400 => format!("{} min left", s.div_ceil(60)),
        s => format!("{} h left", s.div_ceil(3600)),
    }
}

impl Browser {
    /// Decides what happens to the downloads that the engine has just announced.
    pub fn start_downloads(&mut self) -> AnyResult {
        for (tab, args, deferral) in self.starting.take() {
            let operation = unsafe { args.DownloadOperation()? };
            let url = text(|p| unsafe { operation.Uri(p) })?;
            let page = match self.tabs.iter().find(|t| Some(t.id) == tab) {
                Some(tab) => tab.url()?,
                None => String::new(), // Charlotte's own, such as exported bookmarks.
            };
            let path = PathBuf::from(text(|p| unsafe { args.ResultFilePath(p) })?);
            // After a lost connection the engine tries again by itself, and announces the same file a second time.
            let mut received = 0;
            unsafe { operation.BytesReceived(&mut received)? };
            if received > 0
                && let Some(download) =
                    self.downloads.iter_mut().find(|d| d.url == url && d.waiting.is_none() && d.file().exists())
            {
                unsafe {
                    args.SetResultFilePath(&HSTRING::from(download.file().as_path()))?;
                    deferral.Complete()?;
                }
                watch(&operation, download.id, &self.proxy)?;
                download.earlier.push(std::mem::replace(&mut download.operation, operation));
                continue;
            }
            let risk = risk(&url, &page, &self.bad_certificates, |url| self.shield.is_dangerous(url));
            let id = history::now().max(self.downloads.last().map_or(0, |last| last.id + 1));
            let from = [url.strip_prefix("blob:").unwrap_or(&url), &page].into_iter().find(|url| is_web(url));
            let from = from.map_or("", |url| site(url)).to_string();
            let mut total = 0;
            unsafe { operation.TotalBytesToReceive(&mut total)? };
            self.downloads.push(Download {
                id,
                tab,
                url,
                name: path.file_name().unwrap_or_default().to_string_lossy().into(),
                from,
                stage: Stage::Asking,
                operation,
                earlier: Vec::new(),
                waiting: Some((args, deferral)),
                folder: PathBuf::new(),
                target: PathBuf::new(),
                received: 0,
                total: total.max(0),
                speed: 0.0,
                measured: Instant::now(),
                vouched: false,
            });
            match risk {
                Some(why) => {
                    self.set_stage(id, Stage::Blocked(why));
                    self.open_downloads()?;
                }
                None => self.ask_where(id),
            }
        }
        self.show_downloads()
    }

    fn download(&mut self, id: u64) -> Option<&mut Download> {
        self.downloads.iter_mut().find(|download| download.id == id)
    }

    fn set_stage(&mut self, id: u64, stage: Stage) {
        if let Some(download) = self.download(id) {
            download.stage = stage;
        }
    }

    fn ask_where(&mut self, id: u64) {
        self.set_stage(id, Stage::Asking);
        let Some(name) = self.download(id).map(|download| download.name.clone()) else { return };
        let (window, proxy) = (self.window.hwnd(), self.proxy.clone());
        // Tests can't use the window that asks.
        let test = std::env::var_os("CHARLOTTE_SAVE_TO").map(|folder| Path::new(&folder).join(&name));
        thread::spawn(move || {
            let place = test.map_or_else(|| native::ask_where(window, &name), |path| Ok(Some(path)));
            send(&proxy, Msg::Download(id, Event::Place(place.map_err(|error| error.to_string()))));
        });
    }

    pub fn download_event(&mut self, id: u64, event: Event) -> AnyResult {
        let proxy = self.proxy.clone();
        let Some(download) = self.downloads.iter_mut().find(|download| download.id == id) else { return Ok(()) };
        match event {
            // It was canceled while the user was still choosing.
            Event::Place(_) if download.waiting.is_none() => return Ok(()),
            Event::Place(Ok(None)) => self.drop_download(id),
            Event::Place(Err(why)) => {
                download.drop_file();
                download.stage = Stage::Failed(why, false);
                self.open_downloads()?;
            }
            Event::Place(Ok(Some(target))) => {
                if let Err(error) = download.save_to(target) {
                    download.drop_file();
                    download.stage = Stage::Failed(format!("Charlotte can't save there. ({error})"), false);
                } else {
                    let (folder, file) = (download.folder.clone(), download.file());
                    watch(&download.operation, id, &proxy)?;
                    if is_program(&file) {
                        wait_for(file, id, &proxy);
                    }
                    if !self.private {
                        self.finished.edit(|list| list.unfinished.push(folder))?;
                    }
                    // A small file may have arrived before anyone was watching.
                    return self.download_event(id, Event::Moved).and_then(|()| self.open_downloads());
                }
                self.open_downloads()?;
            }
            Event::Arrived => {
                let mut state = COREWEBVIEW2_DOWNLOAD_STATE::default();
                unsafe { download.operation.State(&mut state)? };
                if state != COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS
                    || !matches!(download.stage, Stage::Running | Stage::Paused)
                {
                    return Ok(());
                }
                // After a lost connection, the file has its name before all of it is there.
                let mut received = 0;
                unsafe { download.operation.BytesReceived(&mut received)? };
                if received < download.total || matches!(download.stage, Stage::Paused) {
                    wait_for(download.file(), id, &proxy);
                    return Ok(());
                }
                (download.stage, download.vouched) = (Stage::Unknown, true);
                self.open_downloads()?;
            }
            Event::Moved if !matches!(download.stage, Stage::Running | Stage::Paused | Stage::Unknown) => return Ok(()),
            Event::Moved => {
                download.measure()?;
                let mut state = COREWEBVIEW2_DOWNLOAD_STATE::default();
                unsafe { download.operation.State(&mut state)? };
                match state {
                    COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED => {
                        download.stage = Stage::Checking;
                        let (file, total, vouched) = (download.file(), download.total, download.vouched);
                        thread::spawn(move || {
                            send(&proxy, Msg::Download(id, Event::Checked(check(&file, total, vouched))));
                        });
                    }
                    COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => {
                        let (mut reason, mut again) = Default::default();
                        unsafe {
                            download.operation.InterruptReason(&mut reason)?;
                            download.operation.CanResume(&mut again)?;
                        }
                        if reason == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_CANCELED {
                            self.drop_download(id);
                        } else if reason != COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_PAUSED {
                            download.stage = Stage::Failed(failure(reason).into(), again.as_bool());
                            self.open_downloads()?;
                        }
                    }
                    _ => {}
                }
            }
            Event::Checked(Verdict::Fine) => self.finish_download(id)?,
            Event::Checked(Verdict::Suspicious(why)) => {
                download.stage = Stage::Suspicious(why);
                self.open_downloads()?;
            }
            Event::Checked(Verdict::Broken(why)) => {
                download.clean();
                download.stage = Stage::Failed(why, false);
                self.open_downloads()?;
            }
        }
        self.show_downloads()
    }

    /// Moves a checked file to the place the user chose.
    fn finish_download(&mut self, id: u64) -> AnyResult {
        let Some(index) = self.downloads.iter().position(|download| download.id == id) else { return Ok(()) };
        let download = &mut self.downloads[index];
        if let Err(error) = fs::rename(download.file(), &download.target) {
            // The file stays where it is, so the user can free the place and try again.
            download.stage = Stage::Suspicious(format!("The file is fine, but can't be put in its place. ({error})"));
            return self.open_downloads();
        }
        let download = self.downloads.remove(index);
        download.clean();
        let size = fs::metadata(&download.target).map_or(0, |file| file.len());
        let record = Record { id, path: download.target, from: download.from, size };
        if self.private {
            self.finished.data.add(record); // Only in memory.
            return Ok(());
        }
        self.finished.edit(|list| {
            list.unfinished.retain(|folder| *folder != download.folder);
            list.add(record);
        })
    }

    fn drop_download(&mut self, id: u64) {
        if let Some(index) = self.downloads.iter().position(|download| download.id == id) {
            self.downloads.remove(index).drop_file();
        }
    }

    /// A button in the list: "<what> <id>".
    pub fn download_command(&mut self, arg: &str) -> AnyResult {
        let (what, id) = arg.split_once(' ').ok_or("missing download")?;
        let id = id.parse()?;
        let path = self.finished.data.done.iter().find(|record| record.id == id).map(|record| record.path.clone());
        match what {
            "drop" => self.drop_download(id),
            "keep" => match self.download(id).map(|download| &download.stage) {
                Some(Stage::Blocked(_)) => self.ask_where(id),
                Some(Stage::Suspicious(_)) => self.finish_download(id)?,
                _ => {}
            },
            "pause" | "resume" => {
                let Some(download) = self.download(id) else { return Ok(()) };
                let pause = what == "pause";
                unsafe { if pause { download.operation.Pause()? } else { download.operation.Resume()? } };
                (download.stage, download.speed) = (if pause { Stage::Paused } else { Stage::Running }, 0.0);
            }
            "warning" => {
                let from = self.download(id).and_then(|download| download.tab);
                let tab = self.tabs.iter().find(|tab| Some(tab.id) == from).unwrap_or(self.active_tab());
                if let Some(view) = &tab.view {
                    self.asked_engine.set(true);
                    unsafe { view.webview().cast::<ICoreWebView2_9>()?.OpenDefaultDownloadDialog()? };
                    return self.run_script(Ui::Toolbar, "closeMenu()"); // It would cover the warning.
                }
            }
            "open" => path.iter().for_each(|path| native::open_file(HWND(self.window.hwnd() as _), path)),
            "folder" => {
                if let Some(path) = path {
                    // Explorer has its own way of reading quotes.
                    let show = format!("/select,\"{}\"", path.display());
                    std::process::Command::new("explorer.exe").raw_arg(show).spawn()?;
                }
            }
            "forget" => self.forget_downloads(|record| record.id == id)?,
            _ => {}
        }
        self.show_downloads()
    }

    /// Removes finished downloads from the list. The files stay.
    pub fn forget_downloads(&mut self, gone: impl Fn(&Record) -> bool) -> AnyResult {
        if !self.finished.data.done.iter().any(&gone) {
            return Ok(());
        }
        if self.private {
            self.finished.data.done.retain(|record| !gone(record));
            return Ok(());
        }
        self.finished.edit(|list| list.done.retain(|record| !gone(record)))
    }

    /// Sends the list to the toolbar.
    pub fn show_downloads(&mut self) -> AnyResult {
        let busy: Vec<_> = self.leaving.iter().map(|(tab, _)| self.is_downloading(*tab)).collect();
        let mut busy = busy.into_iter();
        self.leaving.retain(|_| busy.next().unwrap_or_default());
        let running = self.downloads.iter().filter(|d| matches!(d.stage, Stage::Running | Stage::Paused));
        let (received, total) = running.fold((0, 0), |(a, b), d| (a + d.received, b + d.total));
        let done = self.finished.data.done.iter().rev().map(Record::row);
        let rows: Vec<_> = self.downloads.iter().rev().map(Download::row).chain(done).collect();
        let state = json!({
            "rows": rows,
            "part": (total > 0).then(|| received as f64 / total as f64),
            "busy": !self.downloads.is_empty(),
            "bad": self.downloads.iter().any(|d| matches!(d.stage, Stage::Blocked(_) | Stage::Unknown | Stage::Suspicious(_) | Stage::Failed(..))),
        });
        self.run_script(Ui::Toolbar, &format!("setDownloads({state})"))
    }

    /// Opens the list over the page, without taking the keyboard.
    fn open_downloads(&mut self) -> AnyResult {
        self.show_downloads()?;
        self.run_script(Ui::Toolbar, "openDownloads()")
    }

    /// How many downloads closing the window would lose.
    pub fn unfinished_downloads(&self) -> usize {
        self.downloads.iter().filter(|download| download.matters()).count()
    }

    /// Is something of this tab still on its way? The engine stops a download when its page closes.
    pub fn is_downloading(&self, tab: u32) -> bool {
        self.downloads.iter().any(|download| download.tab == Some(tab) && download.matters())
    }

    /// Deletes what an earlier run couldn't, such as after a crash. Only while no other window may be using it.
    pub fn clean_downloads(&mut self) -> AnyResult {
        if self.private || self.finished.data.unfinished.is_empty() || !self.is_only_window()? {
            return Ok(());
        }
        self.finished.edit(|list| {
            list.unfinished.retain(|folder| fs::remove_dir_all(folder).is_err() && folder.exists());
        })
    }
}

/// Tells when a file has its real name, which the engine gives it at the very end.
fn wait_for(file: PathBuf, id: u64, proxy: &EventLoopProxy<Msg>) {
    let proxy = proxy.clone();
    thread::spawn(move || {
        while !file.exists() {
            if !file.parent().is_some_and(Path::exists) {
                return; // It was canceled.
            }
            thread::sleep(Duration::from_secs(1));
        }
        thread::sleep(Duration::from_secs(1)); // Without a question, the engine is done long before that.
        send(&proxy, Msg::Download(id, Event::Arrived));
    });
}

/// Tells about progress a few times a second, and about every change of state.
fn watch(operation: &ICoreWebView2DownloadOperation, id: u64, proxy: &EventLoopProxy<Msg>) -> AnyResult {
    let (bytes, states) = (proxy.clone(), proxy.clone());
    let last = Cell::new(Instant::now());
    let progress = BytesReceivedChangedEventHandler::create(Box::new(move |_, _| {
        if last.get().elapsed().as_millis() >= 250 {
            last.set(Instant::now());
            send(&bytes, Msg::Download(id, Event::Moved));
        }
        Ok(())
    }));
    let state = StateChangedEventHandler::create(Box::new(move |_, _| {
        send(&states, Msg::Download(id, Event::Moved));
        Ok(())
    }));
    unsafe {
        operation.add_BytesReceivedChanged(&progress, &mut Default::default())?;
        Ok(operation.add_StateChanged(&state, &mut Default::default())?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsafe_places() {
        let bad = HashSet::from(["wrong.example".to_string()]);
        let risk = |url, page| risk(url, page, &bad, |url| site(url) == "evil.example");
        let safe = "https://good.example/";
        assert_eq!(risk("https://good.example/a.zip", safe), None);
        assert_eq!(risk("blob:https://good.example/1-2", safe), None);
        assert_eq!(risk("data:text/plain,hi", safe), None);
        for near in ["http://localhost:8/a", "http://127.0.0.1/a", "http://[::1]:80/a", "http://192.168.1.2:5000/a"] {
            assert_eq!(risk(near, near), None, "{near}");
        }
        assert!(risk("http://good.example/a.zip", safe).unwrap().contains("isn't encrypted"));
        assert!(risk("HTTP://good.example/a.zip", safe).is_some());
        assert!(risk("https://good.example/a.zip", "http://plain.example/").unwrap().contains("plain.example"));
        assert!(risk("http://localhost.evil.com/a", safe).is_some());
        assert!(risk("https://wrong.example/a", safe).unwrap().contains("certificate"));
        assert!(risk("https://evil.example/a", safe).unwrap().contains("dangerous"));
        assert!(risk("data:text/plain,hi", "https://evil.example/").is_some());
    }

    #[test]
    fn odd_files() {
        let odd = |name, program, signed| suspicion(name, program, || signed).is_some();
        for name in ["photo.jpg", "my.report.pdf", "archive.tar.gz", "README", "a.b.docx", "js"] {
            assert!(!odd(name, false, false), "{name}");
        }
        assert!(!odd("setup.exe", true, true));
        assert!(!odd("setup-1.2.exe", true, true));
        for (name, program) in
            [("setup.exe", true), ("setup.EXE. ", true), ("run.bat", false), ("photo.jpg", true), ("README", true)]
        {
            assert!(odd(name, program, false), "{name}");
        }
        assert!(odd("invoice.pdf.exe", true, true));
        assert!(odd("invoice\u{202e}fdp.exe", true, true));
    }

    #[test]
    fn only_deletes_its_own_folders() {
        assert!(is_ours(Path::new(r"C:\Users\me\Downloads\charlotte-download-7")));
        for path in [r"C:\Users\me\Downloads", "charlotte-download-7", r"C:\", ""] {
            assert!(!is_ours(Path::new(path)), "{path}");
        }
    }

    #[test]
    fn readable_numbers() {
        assert_eq!([size(5), size(1536), size(20 << 20), size(3 << 30)], ["5 bytes", "1.5 KB", "20 MB", "3.0 GB"]);
        assert_eq!([left(0.2), left(61.0), left(7200.0)], ["1 s left", "2 min left", "2 h left"]);
    }
}
