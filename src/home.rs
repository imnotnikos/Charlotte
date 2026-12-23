//! What the Home Tab shows: favorite tiles and settings.
use base64::prelude::*;
use serde::{Deserialize, Serialize};

use crate::{address::is_web, bookmarks::is_icon, store::Document};

#[derive(Serialize, Deserialize, Clone)]
#[serde(default, rename_all = "camelCase")]
pub struct Home {
    pub suggestions: bool,
    pub bookmarks_bar: bool,
    /// Wallpaper blur in pixels, 0 to 40.
    pub blur: u8,
    /// How solid the cards are, 0 to 100.
    pub opacity: u8,
    /// Sites (host and port) that never notice when you switch away.
    pub focus_sites: Vec<String>,
    /// Sites (host and port) where ads aren't blocked.
    pub unblocked_sites: Vec<String>,
    /// `light`, `paper` or `print`.
    pub wiki_look: String,
    /// What F9 turns on: `interactive` or `advanced`.
    pub wiki_mode: String,
    pub wiki_images: bool,
    /// Sites (host and port) that Wiki Mode leaves alone.
    pub wiki_never: Vec<String>,
    /// Offer to save passwords.
    pub password_offers: bool,
    /// Sites (host and port) where Charlotte never offers to save a password.
    pub password_never: Vec<String>,
    /// How long visits and downloads are listed: `forever`, a number of days, or until Charlotte is `close`d.
    pub history_keep: String,
    /// Sites (host and port, without `www.`) that the user removed from the suggestions.
    pub hidden_sites: Vec<String>,
    /// Unload background tabs.
    pub memory_saver: bool,
    /// After this many minutes,
    pub unload_minutes: u16,
    /// or sooner if more than this many are loaded. 0 is no limit.
    pub loaded_tabs: u16,
    /// Sites (host and port) whose tabs are never unloaded.
    pub stay_sites: Vec<String>,
    /// Restart for a new engine while nobody is using the computer.
    pub auto_update: bool,
    /// In the order the tiles appear.
    pub favorites: Vec<Favorite>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Favorite {
    pub id: u64,
    pub url: String,
    pub title: String,
    pub description: String,
    /// `#rrggbb`, behind the icon.
    pub color: String,
    pub icon: String,
}

impl Default for Home {
    fn default() -> Self {
        let tiles = [
            (
                "https://www.youtube.com/",
                "YouTube",
                "Videos, music and live streams",
                "#c4161c",
                include_str!("brands/youtube.svg"),
            ),
            (
                "https://www.linkedin.com/",
                "LinkedIn",
                "Jobs and professional network",
                "#0a66c2",
                include_str!("brands/linkedin.svg"),
            ),
            (
                "https://store.steampowered.com/",
                "Steam",
                "Games, sales and community",
                "#1b2838",
                include_str!("brands/steam.svg"),
            ),
            ("https://www.twitch.tv/", "Twitch", "Live streams and chat", "#3b2a5c", include_str!("brands/twitch.svg")),
            (
                "https://www.reddit.com/",
                "Reddit",
                "Communities and discussions",
                "#d93a00",
                include_str!("brands/reddit.svg"),
            ),
            (
                "https://discord.com/app",
                "Discord",
                "Voice, video and text chat",
                "#4752c4",
                include_str!("brands/discord.svg"),
            ),
            (
                "https://github.com/",
                "GitHub",
                "Code hosting and projects",
                "#24292f",
                include_str!("brands/github.svg"),
            ),
            (
                "https://www.wikipedia.org/",
                "Wikipedia",
                "The free encyclopedia",
                "#54595d",
                include_str!("brands/wikipedia.svg"),
            ),
        ];
        Self {
            suggestions: true,
            bookmarks_bar: false,
            blur: 0,
            opacity: 55,
            focus_sites: Vec::new(),
            unblocked_sites: Vec::new(),
            wiki_look: "light".into(),
            wiki_mode: "interactive".into(),
            history_keep: "forever".into(),
            wiki_images: true,
            wiki_never: Vec::new(),
            password_offers: true,
            password_never: Vec::new(),
            hidden_sites: Vec::new(),
            memory_saver: true,
            unload_minutes: 1,
            loaded_tabs: 3,
            stay_sites: Vec::new(),
            auto_update: true,
            favorites: (1..)
                .zip(tiles)
                .map(|(id, (url, title, description, color, logo))| Favorite {
                    id,
                    url: url.into(),
                    title: title.into(),
                    description: description.into(),
                    color: color.into(),
                    // The Home Tab shows icons that end in #logo without a white plate.
                    icon: format!("data:image/svg+xml;base64,{}#logo", BASE64_STANDARD.encode(logo)),
                })
                .collect(),
        }
    }
}

impl Document for Home {
    fn check(&self) -> Result<(), String> {
        let is_color = |c: &str| c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit());
        if self.blur > 40 || self.opacity > 100 {
            return Err("A wallpaper setting is out of range.".into());
        }
        if !(1..=1440).contains(&self.unload_minutes) {
            return Err("Tabs can only be unloaded after 1 minute to 24 hours.".into());
        }
        if !matches!(self.wiki_look.as_str(), "light" | "paper" | "print") {
            return Err("That Wiki Mode look doesn't exist.".into());
        }
        if !matches!(self.wiki_mode.as_str(), "interactive" | "advanced") {
            return Err("That Wiki Mode doesn't exist.".into());
        }
        if !matches!(self.history_keep.as_str(), "forever" | "180" | "90" | "30" | "7" | "3" | "close") {
            return Err("History can't be kept for that long.".into());
        }
        for tile in &self.favorites {
            if !is_web(&tile.url) {
                return Err(format!("Only http and https pages can be pinned, not {}", tile.url));
            }
            if !tile.color.is_ascii() || !is_color(&tile.color) || !is_icon(&tile.icon) {
                return Err(format!("The color or icon of {} isn't valid.", tile.title));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules() {
        assert!(Home::default().check().is_ok());
        let breaks = |change: fn(&mut Home)| {
            let mut home = Home::default();
            change(&mut home);
            home.check().is_err()
        };
        assert!(breaks(|h| h.favorites[0].url = "javascript:alert(1)".into()));
        assert!(breaks(|h| h.favorites[0].color = "red;x:y".into()));
        assert!(breaks(|h| h.favorites[0].icon = "https://tracker.example/x.png".into()));
        assert!(breaks(|h| h.wiki_look = "url(x)".into()));
        assert!(breaks(|h| h.wiki_mode = "off".into()));
        assert!(breaks(|h| h.history_keep = "0".into()));
        // Settings added in later versions get their defaults.
        assert!(serde_json::from_str::<Home>("{}").unwrap().memory_saver);
        assert_eq!(serde_json::from_str::<Home>("{}").unwrap().favorites.len(), 8);
    }
}
