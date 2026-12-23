//! Wiki Mode: shows a page as plain text, images and controls. The work happens in wiki.js, inside the page.
use serde_json::{Value, json};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
use windows::core::Result;

use crate::{home::Home, shield::ask};

const RUNNING: &str = "window[Symbol.for('charlotte.wiki')]";
/// Closed shadow roots take a few questions each.
const MAX_CLOSED: u64 = 50;

#[derive(Clone, Copy, PartialEq, Default)]
pub enum Mode {
    #[default]
    Off,
    /// Restyles the page, which keeps running.
    Interactive,
    /// Keeps the rows and columns of the page, and hides its clutter.
    Advanced,
    /// Loads the page without its scripts first.
    Strict,
    /// Shows a clean copy that operates the page behind it.
    Rebuilt,
}

impl Mode {
    pub fn name(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Interactive => "interactive",
            Self::Advanced => "advanced",
            Self::Strict => "strict",
            Self::Rebuilt => "rebuilt",
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        [Self::Off, Self::Interactive, Self::Advanced, Self::Strict, Self::Rebuilt]
            .into_iter()
            .find(|mode| mode.name() == name)
    }
}

/// Puts the open page in this mode. `done` hears whether there was enough to show.
pub fn apply(core: &ICoreWebView2, mode: Mode, settings: &Home, done: impl FnOnce(bool) + 'static) -> Result<()> {
    if mode == Mode::Off {
        return ask(core, "Runtime.evaluate", json!({ "expression": format!("{RUNNING}?.off()") }), |_| Ok(()));
    }
    let options = json!({ "mode": mode.name(), "look": settings.wiki_look, "images": settings.wiki_images });
    let script = format!("({})({options})", include_str!("wiki.js").trim_end());
    let again = core.clone();
    let params = json!({ "expression": script, "awaitPromise": true, "returnByValue": true });
    ask(core, "Runtime.evaluate", params, move |answer| {
        done(answer["result"]["value"] != "empty");
        let count = json!({ "expression": format!("{RUNNING}?.closed.length"), "returnByValue": true });
        let core = again.clone();
        ask(&again, "Runtime.evaluate", count, move |answer| {
            let count = answer["result"]["value"].as_u64().unwrap_or(0).min(MAX_CLOSED);
            (0..count).try_for_each(|i| open_closed(&core, i))
        })
    })
}

/// Page scripts can't reach closed shadow roots, but the engine can hand them over.
fn open_closed(core: &ICoreWebView2, index: u64) -> Result<()> {
    let (one, two, three) = (core.clone(), core.clone(), core.clone());
    let host = json!({ "expression": format!("{RUNNING}?.closed[{index}]") });
    ask(core, "Runtime.evaluate", host, move |answer| {
        let host = json!({ "objectId": answer["result"]["objectId"] });
        ask(&one, "DOM.describeNode", host, move |answer| {
            let root = json!({ "backendNodeId": answer["node"]["shadowRoots"][0]["backendNodeId"] });
            if root["backendNodeId"].is_null() {
                return Ok(());
            }
            ask(&two, "DOM.resolveNode", root, move |answer| {
                let call = json!({
                    "objectId": answer["object"]["objectId"],
                    "functionDeclaration": format!("function () {{ {RUNNING}?.shadow(this); }}"),
                });
                ask(&three, "Runtime.callFunctionOn", call, |_: Value| Ok(()))
            })
        })
    })
}
