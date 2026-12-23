//! What is in each menu. The toolbar (ui.html) draws them.
use serde::Serialize;

use crate::bookmarks::Node;

/// A menu entry. Choosing it runs `command`. One with children opens a submenu, and one without a label is a line.
#[derive(Default, Serialize)]
pub struct Item {
    label: String,
    command: String,
    /// A symbol from icons.svg, or an embedded picture.
    icon: String,
    keys: &'static str,
    /// Set for entries that are on or off.
    checked: Option<bool>,
    disabled: bool,
    children: Vec<Item>,
    /// Makes this the zoom row, showing this percentage.
    zoom: Option<u32>,
    /// Makes this a password box. `command` gets what is typed.
    password: bool,
    /// Makes this the list of downloads, which the toolbar already has.
    downloads: bool,
}

impl Item {
    pub fn new(icon: &str, label: &str, command: impl Into<String>) -> Self {
        Self { label: label.into(), command: command.into(), icon: icon.into(), ..Self::default() }
    }
    pub fn line() -> Self {
        Self::default()
    }
    pub fn zoom(percent: u32) -> Self {
        Self { zoom: Some(percent), ..Self::new("zoom", "Zoom", "") }
    }
    pub fn downloads() -> Self {
        Self { downloads: true, ..Self::new("download", "Downloads", "") }
    }
    pub fn password(label: &str, command: &str) -> Self {
        Self { password: true, ..Self::new("key", label, command) }
    }
    pub fn keys(self, keys: &'static str) -> Self {
        Self { keys, ..self }
    }
    pub fn checked(self, on: bool) -> Self {
        Self { checked: Some(on), ..self }
    }
    pub fn children(self, children: Vec<Item>) -> Self {
        Self { children, ..self }
    }
    pub fn enabled(self, on: bool) -> Self {
        Self { disabled: !on, ..self }
    }
}

/// Bookmarks and folders as nested menus.
pub fn tree(nodes: &[Node]) -> Vec<Item> {
    if nodes.is_empty() {
        return vec![Item::new("", "(empty)", "").enabled(false)];
    }
    let item = |node: &Node| {
        let label = if node.title.is_empty() { "Untitled" } else { &node.title };
        match &node.url {
            Some(url) => {
                Item::new(if node.icon.is_empty() { "globe" } else { &node.icon }, label, format!("open {url}"))
            }
            None => Item { children: tree(&node.children), ..Item::new("folder", label, "") },
        }
    };
    nodes.iter().map(item).collect()
}
