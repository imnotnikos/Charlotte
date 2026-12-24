//! Installing and removing Charlotte for one Windows account. The program installs itself: a copy with "setup" in its name
//! is the installer. It needs no administrator rights.
use std::{
    env, fs,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
};

use crate::{AnyResult, native};

const PROGRAM: &str = "charlotte.exe";
const REMOVE: &str = "--uninstall";
/// No questions and no start afterwards, as other installers do it.
const SILENT: &str = "/S";
const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Charlotte";
const NOTICES: [(&str, &str); 2] =
    [("LICENSE.txt", include_str!("../LICENSE")), ("THIRD-PARTY.txt", include_str!("../THIRD-PARTY.txt"))];

/// Installs or removes Charlotte if this start is about that. Otherwise it's a normal start.
pub fn run() -> AnyResult<bool> {
    if env::args().nth(1).is_some_and(|arg| arg == native::LINK) {
        return Ok(false); // What follows comes from another program, and must not remove anything.
    }
    let this = env::current_exe()?;
    let silent = env::args().any(|arg| arg == SILENT);
    let remove = env::args().any(|arg| arg == REMOVE);
    if !remove && !is_setup(&this) {
        return Ok(false);
    }
    let folder = PathBuf::from(env::var("LOCALAPPDATA")?).join("Programs").join("Charlotte");
    let link = PathBuf::from(env::var("APPDATA")?).join(r"Microsoft\Windows\Start Menu\Programs\Charlotte.lnk");
    let result = if remove { uninstall(&folder, &link, silent) } else { install(&this, &folder, &link, silent) };
    match result {
        Err(error) if !silent => native::tell(&error.to_string(), true),
        result => result?,
    }
    Ok(true)
}

fn is_setup(program: &Path) -> bool {
    program.file_stem().is_some_and(|name| name.to_string_lossy().to_lowercase().contains("setup"))
}

fn install(this: &Path, folder: &Path, link: &Path, silent: bool) -> AnyResult {
    if wry::webview_version().is_err() {
        return Err("Charlotte needs Microsoft Edge WebView2, which is missing on this PC. Get the \"Evergreen \
                    Bootstrapper\" from developer.microsoft.com/microsoft-edge/webview2, then run this again."
            .into());
    }
    if !silent && !native::ask("Install Charlotte for your Windows account?") {
        return Ok(());
    }
    fs::create_dir_all(folder)?;
    let program = folder.join(PROGRAM);
    fs::copy(this, &program).map_err(|error| {
        format!("Charlotte can't be installed. If it's open, close all of its windows and try again. ({error})")
    })?;
    for (name, text) in NOTICES {
        fs::write(folder.join(name), text)?;
    }
    if let Some(menu) = link.parent() {
        fs::create_dir_all(menu)?;
    }
    native::save_link(link, &program)?;
    let quoted = format!("\"{}\"", program.display());
    for (name, value) in [
        ("DisplayName", "Charlotte"),
        ("DisplayVersion", env!("CARGO_PKG_VERSION")),
        ("DisplayIcon", &quoted),
        ("InstallLocation", &folder.display().to_string()),
        ("UninstallString", &format!("{quoted} {REMOVE}")),
        ("QuietUninstallString", &format!("{quoted} {REMOVE} {SILENT}")),
    ] {
        native::set_registry(KEY, name, value)?;
    }
    native::register_browser("Software", &program)?;
    if !silent {
        Command::new(program).spawn()?;
    }
    Ok(())
}

fn uninstall(folder: &Path, link: &Path, silent: bool) -> AnyResult {
    let question = "Remove Charlotte?\n\nYour bookmarks, passwords and settings stay in %LOCALAPPDATA%\\Charlotte. Delete \
                    that folder yourself if you don't want them anymore.";
    if !silent && !native::ask(question) {
        return Ok(());
    }
    // A running program can't delete itself, but a renamed one shows that no other window uses it.
    let (program, old) = (folder.join(PROGRAM), folder.join("charlotte.old"));
    fs::rename(&program, &old)?;
    if link.exists() {
        fs::remove_file(link)?;
    }
    native::delete_registry(KEY)?;
    native::unregister_browser("Software")?;
    let files = NOTICES.map(|(name, _)| format!("Charlotte\\{name}")).join(" ");
    // Only its own files, and the folder only if nothing else is in it. The names are relative, so no path needs quoting.
    let command = format!("/c ping -n 3 127.0.0.1 >nul & del /q {files} Charlotte\\charlotte.old & rmdir Charlotte");
    const NO_WINDOW: u32 = 0x0800_0000;
    let programs = folder.parent().ok_or("no folder")?;
    Command::new("cmd.exe").raw_arg(command).current_dir(programs).creation_flags(NO_WINDOW).spawn()?;
    if !silent {
        native::tell("Charlotte was removed.", false);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_installer() {
        for name in ["Charlotte-Setup.exe", "Charlotte-Setup (1).exe", "charlotte-setup-0.1.0.exe"] {
            assert!(is_setup(&Path::new(r"C:\Downloads").join(name)), "{name}");
        }
        assert!(!is_setup(Path::new(r"C:\setup\charlotte.exe")));
    }
}
