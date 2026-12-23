//! What is remembered of the open tabs while Charlotte restarts, and of closed ones.
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(default)]
pub struct SavedTab {
    pub url: String,
    pub title: String,
    pub pinned: bool,
    pub muted: bool,
    /// The nearest is last.
    pub past: Vec<String>,
    pub future: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(default)]
pub struct Session {
    pub active: usize,
    pub tabs: Vec<SavedTab>,
    /// Another window was in front, so the new one stays behind it.
    pub behind: bool,
    pub minimized: bool,
}
