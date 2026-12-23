//! Bookmarks: a tree of folders and links. The top level is what the bookmarks bar shows.
use std::{collections::HashSet, time::SystemTime};

use serde::{Deserialize, Serialize};

use crate::{address::is_web, store::Document};

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Bookmarks {
    pub items: Vec<Node>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Node {
    pub id: u64,
    pub title: String,
    /// When it was added, in seconds since 1970.
    pub added: u64,
    /// Folders have no URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// A `data:` image, or empty.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub icon: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Node>,
}

fn walk<'a>(items: &'a [Node], visit: &mut impl FnMut(&'a Node)) {
    for node in items {
        visit(node);
        walk(&node.children, visit);
    }
}

impl Bookmarks {
    pub fn find(&self, matches: impl Fn(&Node) -> bool) -> Option<&Node> {
        let mut found = None;
        walk(&self.items, &mut |node| {
            if found.is_none() && matches(node) {
                found = Some(node);
            }
        });
        found
    }

    pub fn find_url(&self, url: &str) -> Option<&Node> {
        self.find(|node| node.url.as_deref() == Some(url))
    }

    pub fn add(&mut self, title: &str, url: &str, icon: &str) {
        let mut last = 0;
        walk(&self.items, &mut |node| last = last.max(node.id));
        let added = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |t| t.as_secs());
        self.items.push(Node {
            id: last + 1,
            title: title.into(),
            added,
            url: Some(url.into()),
            icon: icon.into(),
            children: Vec::new(),
        });
    }

    pub fn remove(&mut self, id: u64) {
        fn remove(items: &mut Vec<Node>, id: u64) {
            items.retain(|node| node.id != id);
            items.iter_mut().for_each(|node| remove(&mut node.children, id));
        }
        remove(&mut self.items, id);
    }
}

impl Document for Bookmarks {
    fn check(&self) -> Result<(), String> {
        let (mut ids, mut problem) = (HashSet::new(), None);
        walk(&self.items, &mut |node| {
            if !ids.insert(node.id) {
                problem = Some(format!("Two bookmarks share the number {}.", node.id));
            }
            if let Some(url) = &node.url
                && (!is_web(url) || !node.children.is_empty())
            {
                problem = Some(format!("Only http and https pages can be bookmarked, not {url}"));
            }
            if !is_icon(&node.icon) {
                problem = Some("A bookmark icon must be an embedded image.".into());
            }
        });
        problem.map_or(Ok(()), Err)
    }
}

/// Icons are stored inside the file, so showing them never contacts a site.
pub fn is_icon(icon: &str) -> bool {
    icon.is_empty() || icon.starts_with("data:image/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tree() {
        let mut marks: Bookmarks = serde_json::from_str(
            r#"{"items":[{"id":1,"title":"Folder","added":5,"children":[
                {"id":7,"title":"Deep","added":6,"url":"https://deep.example/"}]}]}"#,
        )
        .unwrap();
        marks.add("New", "https://new.example/", "");
        assert_eq!(marks.find_url("https://new.example/").unwrap().id, 8);
        assert!(marks.check().is_ok());
        marks.remove(7);
        assert!(marks.find_url("https://deep.example/").is_none() && marks.items.len() == 2);

        marks.add("Script", "javascript:alert(1)", "");
        assert!(marks.check().is_err());
    }
}
