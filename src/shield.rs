//! Blocks ads and trackers in the pages: requests, leftover boxes, and the scripts that lists use against stubborn ads.
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, HashSet},
    rc::Rc,
};

use adblock::{Engine, cosmetic_filter_cache::ProceduralOrActionFilter, request::Request};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use serde_json::{Value, json};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    Win32::UI::Shell::SHCreateMemStream,
    core::{BOOL, HSTRING, Interface, PWSTR, Result, h},
};

use crate::{address::is_web, lists, site};

/// Shared by all tabs.
#[derive(Default)]
pub struct Shield {
    /// Empty until the first lists have been downloaded.
    engine: RefCell<Option<Engine>>,
    /// Sites (host and port) where the user turned blocking off.
    pub paused: RefCell<Vec<String>>,
    /// Dangerous places, for `lists::is_listed`.
    pub dangers: RefCell<Vec<u64>>,
    /// Dangerous sites (host and port) that the user opened anyway. Until Charlotte closes.
    pub trusted: RefCell<HashSet<String>>,
}

/// What the shield knows about the page in one tab.
#[derive(Default)]
pub struct Page {
    pub blocked: Cell<u32>,
    /// The toolbar already knows that the number went up, and will read it soon.
    pub announced: Cell<bool>,
    /// Where the tab itself is going. Everything else it loads can be blocked.
    target: RefCell<String>,
    /// It goes there by sending a form.
    sending: Cell<bool>,
    /// The last address that lost its tracking codes. If the site adds them again, it may keep them.
    cleaned: RefCell<String>,
    /// An address that the tab was kept from opening. The engine may already be sending the request for it.
    refused: RefCell<String>,
    /// The open page is the answer to a sent form.
    pub posted: Cell<bool>,
    /// Goes up with every page, so late answers for an earlier one are ignored.
    turn: Cell<u32>,
    /// The script registered for each site, and its number once the engine has given it one.
    scripts: RefCell<HashMap<String, (String, Option<String>)>>,
}

impl Page {
    /// Removes the scripts of all sites but one. The engine does this too late for a page that is already on its way.
    pub fn forget(&self, core: &ICoreWebView2, keep: Option<&str>) -> Result<()> {
        let old: Vec<_> = self.scripts.borrow_mut().extract_if(|host, _| Some(host.as_str()) != keep).collect();
        old.into_iter().filter_map(|(_, (_, id))| id).try_for_each(|id| remove(core, id))
    }
}

fn remove(core: &ICoreWebView2, script: String) -> Result<()> {
    unsafe { core.RemoveScriptToExecuteOnDocumentCreated(&HSTRING::from(script)) }
}

impl Shield {
    pub fn load(&self, engine: &[u8]) {
        let mut new = Engine::default();
        if new.deserialize(engine).is_ok() {
            new.use_resources(lists::resources());
            *self.engine.borrow_mut() = Some(new);
        }
    }

    pub fn is_on(&self, url: &str) -> bool {
        is_web(url) && !self.paused.borrow().iter().any(|s| s == site(url))
    }

    pub fn is_dangerous(&self, url: &str) -> bool {
        lists::is_listed(&self.dangers.borrow(), url) && !self.trusted.borrow().contains(site(url))
    }

    /// `None` lets the request through. Otherwise it's blocked, and may get a stand-in: its type and content.
    fn check(&self, url: &str, page: &str, kind: &str, method: &str) -> Option<Option<(String, Vec<u8>)>> {
        let engine = self.engine.borrow();
        let result = engine.as_ref()?.check_network_request(&Request::new(url, page, kind, method).ok()?);
        result.should_block().then(|| {
            let (kind, data) = result.redirect.as_ref()?.strip_prefix("data:")?.split_once(";base64,")?;
            Some((kind.into(), BASE64_STANDARD.decode(data).ok()?))
        })
    }

    /// A script that prepares a page before its own scripts run, if any list has something for that site.
    fn prepare(&self, url: &str) -> Option<String> {
        let engine = self.engine.borrow();
        let found = engine.as_ref()?.url_cosmetic_resources(url);
        let mut css = hide(found.hide_selectors);
        for action in &found.procedural_actions {
            if let Some((selector, style)) =
                serde_json::from_str::<ProceduralOrActionFilter>(action).ok().and_then(|action| action.as_css())
            {
                css += &format!("{selector}{{{style}}}\n");
            }
        }
        if css.is_empty() && found.injected_script.is_empty() {
            return None;
        }
        let (host, css, script) = (json!(site(url)), json!(css), found.injected_script);
        // The engine runs this in every frame of the tab.
        Some(format!(
            "(() => {{ if (location.host !== {host}) return;\n\
             {{ const sheet = new CSSStyleSheet(); sheet.replaceSync({css}); document.adoptedStyleSheets.push(sheet); }}\n\
             {script}\n}})()"
        ))
    }

    /// Rules for boxes with a well-known class or id, which apply on every site.
    fn hide_names(&self, url: &str, names: &[String]) -> String {
        let engine = self.engine.borrow();
        let Some(engine) = engine.as_ref() else { return String::new() };
        let found = engine.url_cosmetic_resources(url);
        if found.generichide {
            return String::new();
        }
        let of = |mark| names.iter().filter_map(move |name| name.strip_prefix(mark));
        hide(engine.hidden_class_id_selectors(of('.'), of('#'), &found.exceptions))
    }
}

/// One rule for each selector, because a browser drops a whole rule if it doesn't understand one part.
fn hide(selectors: impl IntoIterator<Item = String>) -> String {
    selectors.into_iter().map(|selector| format!("{selector}{{display:none!important}}\n")).collect()
}

fn read(get: impl FnOnce(*mut PWSTR) -> Result<()>) -> Result<String> {
    let mut text = PWSTR::null();
    get(&mut text)?;
    Ok(take_pwstr(text))
}

pub fn connect(
    core: &ICoreWebView2,
    environment: ICoreWebView2Environment,
    shield: &Rc<Shield>,
    page: &Rc<Page>,
    blocked: impl Fn() + 'static,
    danger: impl Fn(String) + 'static,
) -> Result<()> {
    let mut token = Default::default();
    unsafe {
        core.cast::<ICoreWebView2_22>()?.AddWebResourceRequestedFilterWithRequestSourceKinds(
            h!("*"),
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
        )?;
        let (shared, state) = (shield.clone(), page.clone());
        core.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |core, args| {
                let (Some(core), Some(args)) = (core, args) else { return Ok(()) };
                let request = args.Request()?;
                let url = read(|p| request.Uri(p))?;
                let top = read(|p| core.Source(p))?;
                let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT::default();
                args.ResourceContext(&mut context)?;
                let kind = match context {
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT if url == *state.target.borrow() => {
                        state.sending.set(read(|p| request.Method(p))? == "POST");
                        if shared.is_on(&url) {
                            // Global Privacy Control: in some countries, sites must not sell data then.
                            request.Headers()?.SetHeader(h!("Sec-GPC"), h!("1"))?;
                        }
                        return Ok(());
                    }
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT if url == *state.refused.borrow() => {
                        let nothing =
                            environment.CreateWebResourceResponse(None, 403, h!("Blocked by Charlotte"), h!(""))?;
                        return args.SetResponse(&nothing);
                    }
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT => "subdocument",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET => "stylesheet",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => "image",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA => "media",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT => "font",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT => "script",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING => "ping",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST
                    | COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH
                    | COREWEBVIEW2_WEB_RESOURCE_CONTEXT_EVENT_SOURCE => "xhr",
                    _ => "other",
                };
                if !shared.is_on(&top) {
                    return Ok(());
                }
                if context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT {
                    request.Headers()?.SetHeader(h!("Sec-GPC"), h!("1"))?;
                }
                let found = if shared.is_dangerous(&url) {
                    Some(None)
                } else {
                    shared.check(&url, &top, kind, &read(|p| request.Method(p))?)
                };
                let Some(stand_in) = found else { return Ok(()) };
                let response = match stand_in {
                    Some((mime, content)) => environment.CreateWebResourceResponse(
                        SHCreateMemStream(Some(&content)).as_ref(),
                        200,
                        h!("OK"),
                        &HSTRING::from(format!("Content-Type: {mime}\r\nAccess-Control-Allow-Origin: *")),
                    )?,
                    None => environment.CreateWebResourceResponse(None, 403, h!("Blocked by Charlotte"), h!(""))?,
                };
                args.SetResponse(&response)?;
                state.blocked.set(state.blocked.get() + 1);
                if !state.announced.replace(true) {
                    blocked();
                }
                Ok(())
            })),
            &mut token,
        )?;

        let (shared, state) = (shield.clone(), page.clone());
        core.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |core, args| {
                let (Some(core), Some(args)) = (core, args) else { return Ok(()) };
                let url = read(|p| args.Uri(p))?;
                // Requests are reported without the part after #.
                let place = url.split('#').next().unwrap_or_default().to_string();
                if shared.is_dangerous(&url) {
                    args.SetCancel(true)?;
                    *state.refused.borrow_mut() = place;
                    danger(url);
                    return Ok(());
                }
                if shared.is_on(&url)
                    && let Some(clean) = without_codes(&url)
                    && *state.cleaned.borrow() != clean
                    && !has_body(&args)?
                {
                    args.SetCancel(true)?;
                    *state.refused.borrow_mut() = place;
                    core.Navigate(&HSTRING::from(&clean))?;
                    *state.cleaned.borrow_mut() = clean;
                    return Ok(());
                }
                state.turn.set(state.turn.get() + 1);
                state.blocked.set(0);
                state.sending.set(false); // Also after a redirect, which the engine follows with a plain request.
                *state.target.borrow_mut() = place;
                let on = shared.is_on(&url);
                state.forget(&core, on.then(|| site(&url)))?;
                if on { add_script(&core, &shared, &state, &url) } else { Ok(()) }
            })),
            &mut token,
        )?;
        let state = page.clone();
        core.add_ContentLoading(
            &ContentLoadingEventHandler::create(Box::new(move |_, _| {
                state.posted.set(state.sending.get());
                Ok(())
            })),
            &mut token,
        )?;
        let (shared, state) = (shield.clone(), page.clone());
        core.add_FrameNavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |core, args| {
                let (Some(core), Some(args)) = (core, args) else { return Ok(()) };
                let url = read(|p| args.Uri(p))?;
                if shared.is_dangerous(&url) {
                    return args.SetCancel(true);
                }
                if is_web(&url) && shared.is_on(&read(|p| core.Source(p))?) {
                    add_script(&core, &shared, &state, &url)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        let (shared, state) = (shield.clone(), page.clone());
        core.cast::<ICoreWebView2_2>()?.add_DOMContentLoaded(
            &DOMContentLoadedEventHandler::create(Box::new(move |core, _| {
                let Some(core) = core else { return Ok(()) };
                let url = read(|p| core.Source(p))?;
                if shared.is_on(&url) { start_sweeping(core, shared.clone(), state.clone(), url) } else { Ok(()) }
            })),
            &mut token,
        )?;
    }
    Ok(())
}

/// Is this a form being sent?
fn has_body(args: &ICoreWebView2NavigationStartingEventArgs) -> Result<bool> {
    let mut found = BOOL::default();
    unsafe { args.RequestHeaders()?.Contains(h!("Content-Type"), &mut found)? };
    Ok(found.as_bool())
}

/// The address without the codes that ad networks and newsletters add to recognize people, if it has any.
fn without_codes(url: &str) -> Option<String> {
    const CODES: [&str; 23] = [
        "gclid",
        "gclsrc",
        "gbraid",
        "wbraid",
        "dclid",
        "fbclid",
        "msclkid",
        "twclid",
        "ttclid",
        "yclid",
        "igshid",
        "igsh",
        "li_fat_id",
        "mc_eid",
        "mkt_tok",
        "srsltid",
        "vero_id",
        "oly_enc_id",
        "oly_anon_id",
        "_hsenc",
        "_hsmi",
        "wickedid",
        "s_cid",
    ];
    let (front, hash) = url.split_once('#').map_or((url, None), |(front, hash)| (front, Some(hash)));
    let (page, query) = front.split_once('?')?;
    let is_code = |part: &&str| {
        let name = part.split('=').next().unwrap_or_default();
        name.starts_with("utm_") || CODES.contains(&name)
    };
    if !query.split('&').any(|part| is_code(&part)) {
        return None;
    }
    let kept: Vec<_> = query.split('&').filter(|part| !is_code(part)).collect();
    let query = if kept.is_empty() { String::new() } else { format!("?{}", kept.join("&")) };
    Some(format!("{page}{query}{}", hash.map(|hash| format!("#{hash}")).unwrap_or_default()))
}

/// Registers the script for a site that is about to load in the tab or one of its frames.
fn add_script(core: &ICoreWebView2, shield: &Shield, page: &Rc<Page>, url: &str) -> Result<()> {
    let Some(script) = shield.prepare(url) else { return Ok(()) };
    let host = site(url).to_string();
    // Registering it again would run it twice in the page that is about to load.
    if page.scripts.borrow().get(&host).is_some_and(|(old, _)| *old == script) {
        return Ok(());
    }
    let old = page.scripts.borrow_mut().insert(host.clone(), (script.clone(), None));
    if let Some((_, Some(id))) = old {
        remove(core, id)?;
    }
    let (page, again, added) = (page.clone(), core.clone(), script.clone());
    let done = AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(move |result, id| {
        result?;
        if let Some((script, slot @ None)) = page.scripts.borrow_mut().get_mut(&host)
            && *script == added
        {
            *slot = Some(id);
            return Ok(());
        }
        remove(&again, id)
    }));
    unsafe { core.AddScriptToExecuteOnDocumentCreated(&HSTRING::from(script), &done) }
}

/// Asks the engine something about the page. It answers when the page does, or with an error once the page is gone.
/// This way pages never get a channel to call Charlotte.
pub fn ask(
    core: &ICoreWebView2,
    method: &str,
    params: Value,
    answer: impl FnOnce(Value) -> Result<()> + 'static,
) -> Result<()> {
    let mut answer = Some(answer);
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, text| {
        match (result, serde_json::from_str::<Value>(&text), answer.take()) {
            (Ok(()), Ok(value), Some(answer)) => answer(value),
            _ => Ok(()),
        }
    }));
    unsafe { core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params.to_string()), &done) }
}

fn start_sweeping(core: ICoreWebView2, shield: Rc<Shield>, page: Rc<Page>, url: String) -> Result<()> {
    let turn = page.turn.get();
    let again = core.clone();
    ask(&core, "Runtime.evaluate", json!({ "expression": include_str!("sweeper.js") }), move |sweeper| {
        let Some(id) = sweeper["result"]["objectId"].as_str() else { return Ok(()) };
        sweep(again, shield, page, url, turn, id.into(), String::new())
    })
}

fn sweep(
    core: ICoreWebView2,
    shield: Rc<Shield>,
    page: Rc<Page>,
    url: String,
    turn: u32,
    sweeper: String,
    css: String,
) -> Result<()> {
    let params = json!({
        "objectId": sweeper,
        "functionDeclaration": "function (css) { return this(css); }",
        "arguments": [{ "value": css }],
        "awaitPromise": true,
        "returnByValue": true,
    });
    let again = core.clone();
    ask(&core, "Runtime.callFunctionOn", params, move |names| {
        let Ok(names) = serde_json::from_value::<Vec<String>>(names["result"]["value"].clone()) else { return Ok(()) };
        if page.turn.get() != turn {
            return Ok(());
        }
        let css = shield.hide_names(&url, &names);
        sweep(again, shield, page, url, turn, sweeper, css)
    })
}
