//! Filling in and saving passwords and personal info. fill.js does the part inside the page.
use std::time::Instant;

use serde::Deserialize;
use serde_json::{Value, json};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::core::{Interface, PWSTR, Result, h};
use wry::WebViewExtWindows;

use crate::{
    AnyResult, Browser, Ui,
    address::is_web,
    menus::Item,
    shield::ask,
    site,
    vault::{Login, Person, origin},
};

/// The JavaScript world that only Charlotte's script runs in.
const WORLD: &str = "charlotte";
const MAX_NOTE: usize = 10_000;

/// What fill.js reports. A page that has taken over its renderer could fake these, so they never decide which site a
/// password is for.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Note {
    /// The page's text is there.
    Ready {
        login: bool,
    },
    /// The user clicked a box that can be filled. `box` has its sides in screen pixels.
    Show {
        login: bool,
        keys: bool,
        #[serde(rename = "box")]
        sides: [f64; 4],
    },
    Hide,
    /// A form is on its way, with this in it.
    Sent {
        user: String,
        password: String,
    },
    /// A link with this text was clicked with the middle button, or with Ctrl.
    Behind(String),
    /// The password box went away after that.
    Gone,
}

/// What Charlotte knows about the forms in one tab.
#[derive(Default)]
pub struct Forms {
    /// The engine's number for our world in the open page.
    pub context: Option<i64>,
    /// The page asks for a password.
    pub login: bool,
    /// The site and name of a sign-in that asks for the password on its next page.
    user: (String, String),
    /// The last link that was opened behind the page.
    pub behind: Option<(Instant, String)>,
    /// Typed by the user and not saved yet.
    pub typed: Option<Login>,
}

/// Puts fill.js next to every page of this view. `tell` gets its reports, with the address of the page.
pub fn connect(core: &ICoreWebView2, tell: impl Fn(i64, String, Note) + 'static) -> Result<()> {
    let handler = DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |core, args| {
        let (Some(core), Some(args)) = (core, args) else { return Ok(()) };
        let (mut text, mut url) = (PWSTR::null(), PWSTR::null());
        unsafe {
            args.ParameterObjectAsJson(&mut text)?;
            core.Source(&mut url)?;
        }
        let event: Value = serde_json::from_str(&take_pwstr(text)).unwrap_or_default();
        let note = event["payload"].as_str().filter(|note| note.len() <= MAX_NOTE);
        if let (Some(note), Some(context)) = (note, event["executionContextId"].as_i64())
            && let Ok(note) = serde_json::from_str(note)
        {
            tell(context, take_pwstr(url), note);
        }
        Ok(())
    }));
    unsafe {
        core.GetDevToolsProtocolEventReceiver(h!("Runtime.bindingCalled"))?
            .add_DevToolsProtocolEventReceived(&handler, &mut Default::default())?;
        // Bindings only follow to new pages after `Runtime.enable`, which sites can notice. So each page gets its own.
        core.cast::<ICoreWebView2_2>()?.add_DOMContentLoaded(
            &DOMContentLoadedEventHandler::create(Box::new(|core, _| {
                let Some(core) = core else { return Ok(()) };
                ask(&core, "Runtime.removeBinding", json!({ "name": "charlotteNote" }), |_| Ok(()))?;
                let binding = json!({ "name": "charlotteNote", "executionContextName": WORLD });
                ask(&core, "Runtime.addBinding", binding, |_| Ok(()))
            })),
            &mut Default::default(),
        )?;
    }
    ask(core, "Page.enable", json!({}), |_| Ok(()))?;
    let script = json!({ "source": include_str!("fill.js"), "worldName": WORLD, "runImmediately": true });
    ask(core, "Page.addScriptToEvaluateOnNewDocument", script, |_| Ok(()))
}

/// Runs something in our world. The number of the world makes sure that it's still the same page.
pub fn run(
    core: &ICoreWebView2,
    context: i64,
    script: &str,
    answer: impl FnOnce(Value) -> Result<()> + 'static,
) -> Result<()> {
    ask(core, "Runtime.evaluate", json!({ "expression": script, "contextId": context, "returnByValue": true }), answer)
}

/// What the settings screen can do with the vault.
#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
enum Order {
    Create { password: String },
    Unlock { password: String },
    Lock,
    Change { old: String, new: String },
    SaveLogin { login: Login },
    RemoveLogin { id: u64 },
    SavePerson { person: Person },
    RemovePerson { id: u64 },
    Import { csv: String },
    Reveal { id: u64 },
    Erase,
}

impl Browser {
    /// Does what the settings screen asks. The answer is an error, or a value.
    pub fn vault_order(&mut self, ui: Ui, arg: &str) -> AnyResult {
        let (id, order) = arg.split_once(' ').ok_or("missing order")?;
        let id: u64 = id.parse()?;
        let result = serde_json::from_str(order).map_err(Into::into).and_then(|order| self.obey(order));
        self.show_vault()?;
        let reply = result.map_or_else(|e| json!({ "error": e.to_string() }), |value| json!({ "value": value }));
        self.run_script(ui, &format!("fetched({id}, {reply})"))
    }

    fn obey(&mut self, order: Order) -> AnyResult<Value> {
        let vault = &mut self.vault;
        match order {
            Order::Create { password } => vault.create(&password)?,
            Order::Unlock { password } => vault.unlock(&password)?,
            Order::Lock => vault.lock(),
            Order::Change { old, new } => vault.change_password(&old, &new)?,
            Order::SaveLogin { login } => vault.edit(|s| s.save_login(login))?,
            Order::RemoveLogin { id } => vault.edit(|s| {
                s.logins.retain(|l| l.id != id);
                Ok(())
            })?,
            Order::SavePerson { person } => vault.edit(|s| {
                s.save_person(person);
                Ok(())
            })?,
            Order::RemovePerson { id } => vault.edit(|s| {
                s.people.retain(|p| p.id != id);
                Ok(())
            })?,
            Order::Import { csv } => return Ok(json!(vault.edit(|s| s.import(&csv))?)),
            Order::Reveal { id } => {
                let login = vault.read()?.logins.into_iter().find(|l| l.id == id);
                return Ok(json!(login.ok_or("That password is gone.")?));
            }
            Order::Erase => vault.erase()?,
        }
        Ok(Value::Null)
    }

    /// Tells the settings screen what is in the vault, except for the passwords.
    pub fn show_vault(&mut self) -> AnyResult {
        let exists = self.vault.exists();
        let state = match self.vault.is_open().then(|| self.vault.read()) {
            Some(Ok(secrets)) => {
                let logins: Vec<_> =
                    secrets.logins.iter().map(|l| json!({ "id": l.id, "site": l.site, "user": l.user })).collect();
                json!({ "exists": exists, "open": true, "logins": logins, "people": secrets.people })
            }
            _ => json!({ "exists": exists, "open": false, "logins": [], "people": [] }),
        };
        (0..self.homes.len()).try_for_each(|pane| self.run_script(Ui::Home(pane), &format!("setVault({state})")))
    }

    pub fn lock_if_unused(&mut self) -> AnyResult {
        if self.vault.lock_at.is_some_and(|at| at <= std::time::Instant::now()) {
            self.vault.lock();
            self.show_vault()?;
        }
        Ok(())
    }

    pub fn note(&mut self, id: u32, context: i64, url: &str, note: Note) -> AnyResult {
        let active = id == self.active && !self.fullscreen;
        let Some(tab) = self.tabs.iter_mut().find(|t| t.id == id) else { return Ok(()) };
        let (forms, private) = (&mut tab.forms, self.private);
        forms.context = Some(context);
        match note {
            Note::Ready { login } => {
                forms.login = login;
                // Asking again for the password usually means that it was wrong.
                if !login && active {
                    self.offer()?;
                }
                self.update_toolbar()
            }
            Note::Behind(text) => {
                forms.behind = Some((Instant::now(), text));
                Ok(())
            }
            Note::Gone if active => self.offer(),
            Note::Show { login, keys, sides } if active && self.vault.exists() => {
                forms.login |= login;
                let area = self.pane_areas()[self.active_pane()];
                let scale = self.window.scale_factor();
                let [left, top, right, bottom] = sides;
                // The page can't put the menu on top of the toolbar.
                let y = |y: f64| (f64::from(area.y) + y.clamp(0.0, f64::from(area.height))) / scale;
                let x = |x: f64| (f64::from(area.x) + x.clamp(0.0, f64::from(area.width))) / scale;
                if keys {
                    self.toolbar.focus()?;
                }
                let place = json!([x(left), y(top), x(right), y(bottom)]);
                self.run_script(Ui::Toolbar, &format!("menuOverPage({place}, {keys}, {login})"))
            }
            Note::Hide if active && self.menu_open => self.run_script(Ui::Toolbar, "closeMenu()"),
            // Private windows don't offer to save passwords.
            Note::Sent { user, password } if !private => {
                let Some(site) = origin(url) else { return Ok(()) };
                if password.is_empty() {
                    forms.user = (site, user);
                    return Ok(());
                }
                let user = if user.is_empty() && forms.user.0 == site { forms.user.1.clone() } else { user };
                forms.typed = Some(Login { site, user, password, ..Login::default() });
                Ok(())
            }
            _ => Ok(()),
        }
    }

    /// Forgets the typed password if it's saved already, or if the user doesn't want it saved.
    fn settle(&mut self) -> AnyResult {
        let index = self.active_index();
        let Some(typed) = &self.tabs[index].forms.typed else { return Ok(()) };
        let settings = &self.settings.data;
        let unwanted = !settings.password_offers || settings.password_never.iter().any(|s| s == site(&typed.site));
        let same = |l: &Login| (&l.site, &l.user, &l.password) == (&typed.site, &typed.user, &typed.password);
        if unwanted || self.vault.is_open() && self.vault.read()?.logins.iter().any(same) {
            self.tabs[index].forms.typed = None;
        }
        Ok(())
    }

    /// Offers to save what was typed.
    pub fn offer(&mut self) -> AnyResult {
        self.settle()?;
        if self.active_tab().forms.typed.is_none() || !self.vault.exists() {
            return Ok(());
        }
        self.update_toolbar()?;
        self.run_script(Ui::Toolbar, "offerPassword()")
    }

    /// The menu of the key button (`key`), or the one at a box in the page (`login` or `person`).
    pub fn key_items(&mut self, name: &str) -> AnyResult<Vec<Item>> {
        let manage = || Item::new("gear", "Passwords and autofill", "show settings/passwords");
        if !self.vault.exists() {
            return Ok(vec![Item::new("key", "Set up saved passwords", "show settings/passwords")]);
        }
        if !self.vault.is_open() {
            let label = if self.vault.wrong { "Wrong password, try again" } else { "Master password" };
            return Ok(vec![Item::password(label, "unlock"), Item::line(), manage()]);
        }
        self.settle()?;
        let url = self.active_tab().url()?;
        let secrets = self.vault.read()?;
        if name == "key"
            && let Some(typed) = &self.active_tab().forms.typed
        {
            let known = secrets.logins.iter().any(|l| l.site == typed.site && l.user == typed.user);
            let (question, verb) =
                if known { ("Update the password", "Update") } else { ("Save the password", "Save") };
            let user = if typed.user.is_empty() { "(no name)" } else { &typed.user };
            return Ok(vec![
                Item::new("key", &format!("{question} for {}?", site(&typed.site)), "").enabled(false),
                Item::new("person", user, "").enabled(false),
                Item::line(),
                Item::new("check", verb, "saveTyped"),
                Item::new("x", "Not now", "dropTyped"),
                Item::new("", "Never for this site", "neverSave"),
            ]);
        }
        let label = |text: &str| if text.is_empty() { "(no name)".to_string() } else { text.to_string() };
        let mut items = Vec::new();
        if name != "person" && !self.bad_certificates.contains(site(&url)) {
            let fitting = secrets.logins.iter().filter(|l| l.fits(&url));
            items.extend(fitting.map(|l| Item::new("key", &label(&l.user), format!("fillLogin {}", l.id))));
        }
        if name != "key" && is_web(&url) {
            let people = secrets.people.iter();
            items.extend(people.map(|p| {
                let title = [&p.name, &p.email, &p.street].into_iter().find(|text| !text.is_empty());
                Item::new("person", &label(title.map_or("", |t| t)), format!("fillPerson {}", p.id))
            }));
        }
        if items.is_empty() {
            if name != "key" {
                return Ok(items);
            }
            items.push(Item::new("key", "No saved passwords for this site", "").enabled(false));
        }
        items.extend([Item::line(), manage()]);
        Ok(items)
    }

    /// Fills in what the user picked. The check for the site is repeated in the page, in case it just changed.
    pub fn fill(&mut self, login: bool, id: u64) -> AnyResult {
        let url = self.active_tab().url()?;
        let secrets = self.vault.read()?;
        let host = json!(site(&url));
        let script = if login {
            let found = secrets.logins.iter().find(|l| l.id == id && l.fits(&url));
            found.map(|l| format!("fillLogin({host}, {}, {})", json!(l.user), json!(l.password)))
        } else {
            let found = secrets.people.iter().find(|p| p.id == id).filter(|_| is_web(&url));
            found.map(|p| format!("fillPerson({host}, {})", json!(p)))
        };
        let tab = self.active_tab();
        if let (Some(script), Some(view), Some(context)) = (script, &tab.view, tab.forms.context) {
            view.focus()?;
            run(&view.webview(), context, &script, |_| Ok(()))?;
        }
        Ok(())
    }

    /// Saves the typed password (`save`), or forgets it, maybe for good (`never`).
    pub fn answer_offer(&mut self, save: bool, never: bool) -> AnyResult {
        let index = self.active_index();
        let Some(typed) = self.tabs[index].forms.typed.take() else { return Ok(()) };
        let mut result = Ok(());
        if save {
            result = self.vault.edit(|s| {
                // Keeps the note of the one it replaces.
                let old = s.logins.iter().find(|l| l.site == typed.site && l.user == typed.user);
                let note = old.map(|l| l.note.clone()).unwrap_or_default();
                s.save_login(Login { note, ..typed })
            });
            self.show_vault()?;
        } else if never {
            let host = site(&typed.site).to_string();
            result = self.settings.edit(|s| s.password_never.push(host));
        }
        self.saved(result)
    }
}
