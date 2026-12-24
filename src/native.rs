//! The few things tao doesn't cover: the title bar, uncovering parts of a view, and painting behind the panes.
use std::{
    cell::{Cell, RefCell},
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    time::Duration,
};

use windows::{
    Win32::{
        Foundation::{COLORREF, CloseHandle, ERROR_FILE_NOT_FOUND, HANDLE, HWND, LPARAM, LRESULT, RECT, WPARAM},
        Graphics::Gdi::*,
        Security::WinTrust::*,
        Storage::FileSystem::{FILE_ATTRIBUTE_HIDDEN, SetFileAttributesW},
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
            IPersistFile,
        },
        System::DataExchange::COPYDATASTRUCT,
        System::Registry::{HKEY_CURRENT_USER, REG_SZ, RegDeleteKeyValueW, RegDeleteTreeW, RegSetKeyValueW},
        System::SystemInformation::{GetTickCount, GlobalMemoryStatusEx, MEMORYSTATUSEX},
        System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject},
        UI::{
            HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
            Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
            Shell::{
                ASSOCF_NONE, ASSOCSTR_PROGID, AssocQueryStringW, Common::COMDLG_FILTERSPEC, DefSubclassProc,
                FOLDERID_Downloads, FOS_DONTADDTORECENT, FOS_FORCEFILESYSTEM, FileSaveDialog, IFileSaveDialog,
                IShellItem, IShellLinkW, KF_FLAG_DEFAULT, QUNS_BUSY, QUNS_PRESENTATION_MODE,
                QUNS_RUNNING_D3D_FULL_SCREEN, SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SHChangeNotify, SHGetKnownFolderItem,
                SHQueryUserNotificationState, SIGDN_FILESYSPATH, SetWindowSubclass, ShellExecuteW, ShellLink,
            },
            WindowsAndMessaging::*,
        },
    },
    core::{BOOL, HSTRING, Interface, PCWSTR, PWSTR, Result, h},
};

use crate::{address::is_web, panes::Area};

type OnAddress = Box<dyn Fn(String)>;

thread_local! {
    // All windows live on the main thread.
    static PAINT: Cell<(u32, u32, Option<Area>)> = const { Cell::new((0, 0, None)) };
    static MIN_WIDTH: Cell<i32> = const { Cell::new(0) };
    static ON_ADDRESS: RefCell<Option<OnAddress>> = const { RefCell::new(None) };
}

impl Area {
    fn rect(self) -> RECT {
        RECT { left: self.x, top: self.y, right: self.x + self.width, bottom: self.y + self.height }
    }
}

/// Gives the page area the title bar's space. Windows keeps handling the shadow, snapping and side borders.
pub fn extend_into_title_bar(hwnd: HWND) -> Result<()> {
    unsafe {
        SetWindowSubclass(hwnd, Some(frame_proc), 1, 0).ok()?;
        let flags = SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE;
        SetWindowPos(hwnd, None, 0, 0, 0, 0, flags)
    }
}

unsafe extern "system" fn frame_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_ERASEBKGND {
            return LRESULT(1);
        }
        if msg == WM_PAINT {
            let mut info = PAINTSTRUCT::default();
            let dc = BeginPaint(hwnd, &mut info);
            let fill = |rect: RECT, color| {
                let brush = CreateSolidBrush(COLORREF(color));
                FillRect(dc, &rect, brush);
                let _ = DeleteObject(brush.into());
            };
            let (background, accent, marked) = PAINT.get();
            fill(info.rcPaint, background);
            if let Some(area) = marked {
                fill(area.rect(), accent);
            }
            let _ = EndPaint(hwnd, &info);
            return LRESULT(0);
        }
        if msg == WM_COPYDATA {
            let sent = &*(lparam.0 as *const COPYDATASTRUCT);
            if sent.dwData != ADDRESS || sent.lpData.is_null() || sent.cbData as usize > MAX_ADDRESS {
                return LRESULT(0);
            }
            let bytes = std::slice::from_raw_parts(sent.lpData.cast::<u8>(), sent.cbData as usize);
            let url = std::str::from_utf8(bytes).ok().filter(|url| is_web(url));
            let taken = url
                .is_some_and(|url| ON_ADDRESS.with_borrow(|open| open.as_ref().map(|open| open(url.into())).is_some()));
            return LRESULT(taken as isize);
        }
        if msg == WM_GETMINMAXINFO {
            let result = DefSubclassProc(hwnd, msg, wparam, lparam);
            let least = &mut (*(lparam.0 as *mut MINMAXINFO)).ptMinTrackSize.x;
            *least = MIN_WIDTH.get().max(*least);
            return result;
        }
        if msg != WM_NCCALCSIZE {
            return DefSubclassProc(hwnd, msg, wparam, lparam);
        }
        // Both forms of this message start with the window's rectangle.
        let rect = lparam.0 as *mut RECT;
        let whole = *rect;
        // A fullscreen window is exactly as big as its screen, and gets all of it.
        let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let _ = GetMonitorInfoW(MonitorFromRect(&whole, MONITOR_DEFAULTTONEAREST), &mut screen);
        if whole == screen.rcMonitor {
            return LRESULT(0);
        }
        let result = DefSubclassProc(hwnd, msg, wparam, lparam);
        // A maximized window hangs over the screen edge by the width of its frame.
        let frame = if IsZoomed(hwnd).as_bool() {
            let dpi = GetDpiForWindow(hwnd);
            GetSystemMetricsForDpi(SM_CYSIZEFRAME, dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi)
        } else {
            0
        };
        (*rect).top = whole.top + frame;
        result
    }
}

/// Where a window is when it isn't maximized (left, top, right, bottom), and whether it's maximized.
pub type Place = ([i32; 4], bool);

pub fn place(hwnd: HWND) -> Result<Place> {
    let mut place = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    unsafe { GetWindowPlacement(hwnd, &mut place)? };
    let RECT { left, top, right, bottom } = place.rcNormalPosition;
    let minimized = place.showCmd == SW_SHOWMINIMIZED.0 as u32;
    let maximized =
        place.showCmd == SW_SHOWMAXIMIZED.0 as u32 || minimized && place.flags.contains(WPF_RESTORETOMAXIMIZED);
    Ok(([left, top, right, bottom], maximized))
}

/// Moves a window that isn't shown yet. Windows brings it back if its screen is gone.
/// `behind` shows the window at once without taking the keyboard. Otherwise it's hidden.
pub fn set_place(hwnd: HWND, [left, top, right, bottom]: [i32; 4], behind: bool, minimized: bool) -> Result<()> {
    let show = match (behind, minimized) {
        (false, _) => SW_HIDE,
        (true, false) => SW_SHOWNOACTIVATE,
        (true, true) => SW_SHOWMINNOACTIVE,
    };
    let place = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        showCmd: show.0 as u32,
        rcNormalPosition: RECT { left, top, right, bottom },
        ..Default::default()
    };
    // Reaching a screen with another scale changes the size, so the second call sets it again.
    unsafe { SetWindowPlacement(hwnd, &place).and_then(|()| SetWindowPlacement(hwnd, &place)) }
}

/// Shows only parts of a child window, or all of it if there are none. Clicks on the rest go to what's behind it.
pub fn clip(hwnd: HWND, parts: &[Area]) {
    unsafe {
        if parts.is_empty() {
            SetWindowRgn(hwnd, None, true);
            return;
        }
        let all = CreateRectRgn(0, 0, 0, 0);
        for part in parts {
            let RECT { left, top, right, bottom } = part.rect();
            let one = CreateRectRgn(left, top, right, bottom);
            CombineRgn(Some(all), Some(all), Some(one), RGN_OR);
            let _ = DeleteObject(one.into());
        }
        SetWindowRgn(hwnd, Some(all), true); // Windows owns the region from here.
    }
}

/// Keeps the window at least this wide, and widens it now if needed. tao's own version makes the window taller each time,
/// because it adds a title bar that isn't there.
pub fn set_min_width(hwnd: HWND, width: i32) {
    MIN_WIDTH.set(width);
    let mut rect = RECT::default();
    unsafe {
        if GetWindowRect(hwnd, &mut rect).is_ok() && rect.right - rect.left < width && !IsZoomed(hwnd).as_bool() {
            let flags = SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE;
            let _ = SetWindowPos(hwnd, None, 0, 0, width, rect.bottom - rect.top, flags);
        }
    }
}

/// Sets what the window itself paints between the panes: a background, and a filled area that shows around the active one.
pub fn paint(hwnd: HWND, background: u32, accent: u32, marked: Option<Area>) {
    let new = (background, accent, marked);
    if PAINT.replace(new) != new {
        unsafe {
            let _ = InvalidateRect(Some(hwnd), None, false);
        }
    }
}

/// Puts a child window in front of its siblings, without taking the keyboard.
pub fn raise(hwnd: HWND) -> Result<()> {
    unsafe { SetWindowPos(hwnd, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) }
}

/// Waits until another program has closed, but no longer than ten seconds.
pub fn wait_for_exit(process: u32) {
    unsafe {
        // It fails if the program is already gone.
        if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, process) {
            WaitForSingleObject(handle, 10_000);
            let _ = CloseHandle(handle);
        }
    }
}

/// How much of the memory is in use, in percent.
pub fn memory_load() -> u32 {
    let mut status = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    unsafe { GlobalMemoryStatusEx(&mut status) }.map_or(0, |()| status.dwMemoryLoad)
}

/// Has nobody touched the mouse or keyboard for this long, and is no game, film or presentation filling the screen?
pub fn is_away(after: Duration) -> bool {
    if after.is_zero() {
        return true;
    }
    let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, ..Default::default() };
    // Both count milliseconds and start over after 49 days.
    let idle = unsafe { GetLastInputInfo(&mut last).as_bool().then(|| GetTickCount().wrapping_sub(last.dwTime)) };
    let full = [QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE];
    idle.is_some_and(|ms| Duration::from_millis(ms.into()) >= after)
        && unsafe { SHQueryUserNotificationState() }.is_ok_and(|state| !full.contains(&state))
}

/// Asks where to save a file. `None` if the user changed their mind. It waits for the answer, so call it from its own
/// thread. `window` can't be used meanwhile.
pub fn ask_where(window: isize, name: &str) -> Result<Option<PathBuf>> {
    let ending = Path::new(name).extension().unwrap_or_default().to_string_lossy().to_string();
    let (kind, pattern) =
        (HSTRING::from(format!("{} file", ending.to_uppercase())), HSTRING::from(format!("*.{ending}")));
    let own = COMDLG_FILTERSPEC { pszName: PCWSTR(kind.as_ptr()), pszSpec: PCWSTR(pattern.as_ptr()) };
    let all = COMDLG_FILTERSPEC { pszName: PCWSTR(h!("All files").as_ptr()), pszSpec: PCWSTR(h!("*.*").as_ptr()) };
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let dialog: IFileSaveDialog = CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(dialog.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_DONTADDTORECENT)?;
        // Windows remembers the last folder by itself.
        dialog.SetDefaultFolder(&SHGetKnownFolderItem::<IShellItem>(&FOLDERID_Downloads, KF_FLAG_DEFAULT, None)?)?;
        dialog.SetFileName(&HSTRING::from(name))?;
        if ending.is_empty() {
            dialog.SetFileTypes(&[all])?;
        } else {
            dialog.SetFileTypes(&[own, all])?;
            dialog.SetDefaultExtension(&HSTRING::from(ending))?;
        }
        if dialog.Show(Some(HWND(window as _))).is_err() {
            return Ok(None);
        }
        let path = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let chosen = path.to_hstring().to_os_string().into();
        CoTaskMemFree(Some(path.as_ptr().cast()));
        Ok(Some(chosen))
    }
}

pub fn hide_file(path: &Path) {
    // It only looks tidier.
    let _ = unsafe { SetFileAttributesW(&HSTRING::from(path), FILE_ATTRIBUTE_HIDDEN) };
}

/// Opens a file with the program that Windows uses for it, like a double-click.
pub fn open_file(window: HWND, path: &Path) {
    unsafe { ShellExecuteW(Some(window), h!("open"), &HSTRING::from(path), None, None, SW_SHOWNORMAL) };
}

/// Whether a program carries a signature that Windows trusts, and wasn't changed since it was signed.
pub fn is_signed(path: &Path) -> bool {
    let path = HSTRING::from(path);
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: PCWSTR(path.as_ptr()),
        ..Default::default()
    };
    let mut data = WINTRUST_DATA {
        cbStruct: size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
        ..Default::default()
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // Without a window (-1), it never asks anything.
    unsafe { WinVerifyTrust(HWND(-1_isize as _), &mut action, (&raw mut data).cast()) == 0 }
}

/// A yes or no question.
pub fn ask(question: &str) -> bool {
    unsafe { MessageBoxW(None, &HSTRING::from(question), h!("Charlotte"), MB_YESNO | MB_ICONQUESTION) == IDYES }
}

pub fn tell(message: &str, is_error: bool) {
    let icon = if is_error { MB_ICONERROR } else { MB_ICONINFORMATION };
    unsafe { MessageBoxW(None, &HSTRING::from(message), h!("Charlotte"), icon) };
}

/// Saves a shortcut to a program.
pub fn save_link(path: &Path, program: &Path) -> Result<()> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(&HSTRING::from(program))?;
        link.cast::<IPersistFile>()?.Save(&HSTRING::from(path), true)
    }
}

/// Sets a text in the current user's part of the registry.
pub fn set_registry(key: &str, name: &str, value: &str) -> Result<()> {
    let text: Vec<u16> = value.encode_utf16().chain([0]).collect();
    let bytes = size_of_val(text.as_slice()) as u32;
    let (key, name) = (HSTRING::from(key), HSTRING::from(name));
    unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &key, &name, REG_SZ.0, Some(text.as_ptr().cast()), bytes).ok() }
}

/// Deletes a key with everything in it.
pub fn delete_registry(key: &str) -> Result<()> {
    let result = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(key)) };
    if result == ERROR_FILE_NOT_FOUND { Ok(()) } else { result.ok() }
}

/// Marks an address from another program, which comes after it as one whole argument.
pub const LINK: &str = "--link";
const PAGE: &str = "CharlotteHTML";
const REGISTERED: &str = r"RegisteredApplications";
const CLIENT: &str = r"Clients\StartMenuInternet\Charlotte";

/// Tells Windows that Charlotte is a browser. `base` is "Software", except in tests.
pub fn register_browser(base: &str, program: &Path) -> Result<()> {
    let (icon, start) = (format!("{},0", program.display()), format!("\"{}\"", program.display()));
    let open = format!("{start} {LINK} \"%1\"");
    let (page, client) = (format!(r"{base}\Classes\{PAGE}"), format!(r"{base}\{CLIENT}"));
    let abilities = format!(r"{client}\Capabilities");
    for (key, name, value) in [
        (&page, "", "Web page"),
        (&format!(r"{page}\DefaultIcon"), "", &icon),
        (&format!(r"{page}\shell\open\command"), "", &open),
        (&client, "", "Charlotte"),
        (&format!(r"{client}\DefaultIcon"), "", &icon),
        (&format!(r"{client}\shell\open\command"), "", &start),
        (&abilities, "ApplicationName", "Charlotte"),
        (&abilities, "ApplicationDescription", "Small web browser that is easy on memory"),
        (&abilities, "ApplicationIcon", &icon),
        (&format!(r"{abilities}\URLAssociations"), "http", PAGE),
        (&format!(r"{abilities}\URLAssociations"), "https", PAGE),
        (&format!(r"{abilities}\FileAssociations"), ".htm", PAGE),
        (&format!(r"{abilities}\FileAssociations"), ".html", PAGE),
        (&format!(r"{base}\{REGISTERED}"), "Charlotte", &format!(r"Software\{CLIENT}\Capabilities")),
    ] {
        set_registry(key, name, value)?;
    }
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    Ok(())
}

pub fn unregister_browser(base: &str) -> Result<()> {
    delete_registry(&format!(r"{base}\Classes\{PAGE}"))?;
    delete_registry(&format!(r"{base}\{CLIENT}"))?;
    let key = HSTRING::from(format!(r"{base}\{REGISTERED}"));
    let result = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, &key, h!("Charlotte")) };
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    if result == ERROR_FILE_NOT_FOUND { Ok(()) } else { result.ok() }
}

/// Whether links from other programs open in Charlotte.
pub fn is_default() -> bool {
    let (mut name, mut length) = ([0u16; 200], 200);
    let text = Some(PWSTR(name.as_mut_ptr()));
    let result =
        unsafe { AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_PROGID, h!("https"), PCWSTR::null(), text, &mut length) };
    result.is_ok() && String::from_utf16_lossy(&name[..(length as usize).saturating_sub(1)]) == PAGE
}

/// Windows only lets the user choose, so this opens the place in its settings.
pub fn make_default() -> crate::AnyResult {
    register_browser("Software", &std::env::current_exe()?)?;
    let settings = h!("ms-settings:defaultapps?registeredAppUser=Charlotte");
    let result = unsafe { ShellExecuteW(None, h!("open"), settings, None, None, SW_SHOWNORMAL) };
    if result.0 as usize <= 32 { Err("Open Default apps in Windows' settings.".into()) } else { Ok(()) }
}

pub fn file_url(path: &Path) -> String {
    let encode = |b: u8| match b {
        b'\\' | b'/' => "/".to_string(),
        b':' | b'.' | b'-' | b'_' => char::from(b).to_string(),
        b if b.is_ascii_alphanumeric() => char::from(b).to_string(),
        b => format!("%{b:02X}"),
    };
    let text: String = path.to_string_lossy().bytes().map(encode).collect();
    // A folder of another computer already starts with two slashes.
    if text.starts_with("//") { format!("file:{text}") } else { format!("file:///{text}") }
}

/// Marks what is sent as an address.
const ADDRESS: usize = 0x4348_4152;
const MAX_ADDRESS: usize = 1 << 20;
const DATA: &HSTRING = h!("CharlotteData");

/// Windows with the same data get the same number.
fn data_number(data_dir: &Path) -> HANDLE {
    let mut hasher = DefaultHasher::new();
    data_dir.hash(&mut hasher);
    HANDLE((hasher.finish() as usize | 1) as _)
}

/// From now on, addresses from other programs open in this window.
pub fn take_addresses(hwnd: HWND, data_dir: &Path, open: impl Fn(String) + 'static) -> Result<()> {
    ON_ADDRESS.set(Some(Box::new(open)));
    unsafe { SetPropW(hwnd, DATA, Some(data_number(data_dir))) }
}

/// Gives addresses to the open window that was used last. Returns false if there is none that takes them.
pub fn hand_over(data_dir: &Path, urls: &[String]) -> bool {
    unsafe extern "system" fn look(hwnd: HWND, found: LPARAM) -> BOOL {
        let (number, window) = unsafe { &mut *(found.0 as *mut (HANDLE, HWND)) };
        if unsafe { GetPropW(hwnd, DATA) } == *number {
            *window = hwnd;
            return false.into(); // The first one is in front of the others.
        }
        true.into()
    }
    if urls.is_empty() || !urls.iter().all(|url| is_web(url)) {
        return false;
    }
    let mut found = (data_number(data_dir), HWND::default());
    unsafe {
        let _ = EnumWindows(Some(look), LPARAM(&raw mut found as isize)); // Stopping early counts as an error.
        let window = found.1;
        if window.is_invalid() {
            return false;
        }
        for (index, url) in urls.iter().enumerate() {
            let data = COPYDATASTRUCT { dwData: ADDRESS, cbData: url.len() as u32, lpData: url.as_ptr() as _ };
            let (mut taken, data) = (0, LPARAM(&raw const data as isize));
            SendMessageTimeoutW(window, WM_COPYDATA, WPARAM(0), data, SMTO_ABORTIFHUNG, 5000, Some(&mut taken));
            if taken == 0 {
                return index > 0; // Opening a window for the rest would open the first ones twice.
            }
        }
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        let _ = SetForegroundWindow(window);
    }
    true
}

pub fn show_error(message: &str) {
    unsafe { MessageBoxW(None, &HSTRING::from(message), h!("Charlotte can't start"), MB_ICONERROR) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_become_addresses() {
        assert_eq!(file_url(Path::new(r"C:\a b\50%#1.html")), "file:///C:/a%20b/50%25%231.html");
        assert_eq!(file_url(Path::new(r"\\pc\share\x.html")), "file://pc/share/x.html");
    }

    #[test]
    fn registers_and_leaves_nothing_behind() {
        use windows::Win32::System::Registry::{RRF_RT_REG_SZ, RegGetValueW};
        let base = format!(r"Software\CharlotteTest{}", std::process::id());
        let read = |key: &str, name: &str| {
            let (mut text, mut bytes) = ([0u16; 300], 600);
            let (key, name) = (HSTRING::from(format!(r"{base}\{key}")), HSTRING::from(name));
            let data = Some(text.as_mut_ptr().cast());
            let result =
                unsafe { RegGetValueW(HKEY_CURRENT_USER, &key, &name, RRF_RT_REG_SZ, None, data, Some(&mut bytes)) };
            result.is_ok().then(|| String::from_utf16_lossy(&text[..bytes as usize / 2 - 1]))
        };
        register_browser(&base, Path::new(r"C:\a b\charlotte.exe")).unwrap();
        let command = read(r"Classes\CharlotteHTML\shell\open\command", "");
        let https = read(r"Clients\StartMenuInternet\Charlotte\Capabilities\URLAssociations", "https");
        let listed = read(REGISTERED, "Charlotte");
        unregister_browser(&base).unwrap();
        let left = [read(r"Classes\CharlotteHTML", ""), read(CLIENT, ""), read(REGISTERED, "Charlotte")];
        delete_registry(&base).unwrap();
        assert_eq!(command.as_deref(), Some(r#""C:\a b\charlotte.exe" --link "%1""#));
        assert_eq!(https.as_deref(), Some(PAGE));
        assert_eq!(listed.as_deref(), Some(r"Software\Clients\StartMenuInternet\Charlotte\Capabilities"));
        assert_eq!(left, [None, None, None]);
    }
}
