//! Decides whether typed text is an address or a search.

/// The URL to load for what the user typed. Starting with `?` always searches.
pub fn to_url(input: &str) -> String {
    let text = input.trim();
    match as_address(text) {
        Some(url) => url,
        None => {
            let query = text.strip_prefix('?').unwrap_or(text).trim();
            format!("https://duckduckgo.com/?q={}", percent_encode(query))
        }
    }
}

/// The full URL if the text is an address, or `None` if it should be searched for.
pub fn as_address(input: &str) -> Option<String> {
    let text = input.trim();
    let lower = text.to_ascii_lowercase();
    if text.is_empty() {
        return Some("about:blank".into());
    }
    if let Some(screen) = lower.strip_prefix("charlotte://") {
        return Some(format!("about:blank#{}", screen.trim_end_matches('/')));
    }
    if ["http://", "https://", "file:///", "about:"].iter().any(|s| lower.starts_with(s)) {
        return Some(text.into());
    }
    if text.contains(char::is_whitespace) {
        return None;
    }

    let authority = lower.split(['/', '?', '#']).next().unwrap_or_default();
    let host = match authority.rsplit_once(':') {
        Some((host, port)) if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) => host,
        _ => authority,
    };
    if host == "localhost" || host == "[::1]" || host.parse::<std::net::Ipv4Addr>().is_ok() {
        return Some(format!("http://{text}"));
    }
    // shortcut: any letters after the last dot count as a domain ending, so "node.js" opens as a site.
    // Use the Public Suffix List if that gets annoying. The suggestions offer a search for it meanwhile.
    let (name, ending) = host.rsplit_once('.')?;
    let is_domain = ending.chars().count() >= 2
        && (ending.chars().all(char::is_alphabetic) || ending.starts_with("xn--"))
        && name.split('.').all(|part| !part.is_empty())
        && name.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '.');
    is_domain.then(|| format!("https://{text}"))
}

/// Pages that bookmarks and tiles may point to.
pub fn is_web(url: &str) -> bool {
    let start = url.get(..8).unwrap_or(url).to_ascii_lowercase();
    start.starts_with("http://") || start == "https://"
}

pub fn percent_encode(text: &str) -> String {
    text.bytes()
        .map(|b| if b.is_ascii_alphanumeric() { char::from(b).to_string() } else { format!("%{b:02X}") })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        for (input, url) in [
            ("", "about:blank"),
            (" example.com ", "https://example.com"),
            ("charlotte://settings/privacy", "about:blank#settings/privacy"),
            ("example.com:8443/a?b=c", "https://example.com:8443/a?b=c"),
            ("http://example.com", "http://example.com"),
            ("HTTPS://Example.com", "HTTPS://Example.com"),
            ("localhost:3000/x", "http://localhost:3000/x"),
            ("192.168.1.1", "http://192.168.1.1"),
            ("[::1]:8080", "http://[::1]:8080"),
            ("bücher.de", "https://bücher.de"),
            ("example.xn--p1ai", "https://example.xn--p1ai"),
        ] {
            assert_eq!(to_url(input), url, "input: {input:?}");
        }
    }

    #[test]
    fn searches() {
        for (input, query) in [
            ("rust", "rust"),
            ("what is 3.14", "what%20is%203%2E14"),
            ("3.14", "3%2E14"),
            ("a&b=c#d", "a%26b%3Dc%23d"),
            ("é", "%C3%A9"),
            ("wait...", "wait%2E%2E%2E"),
            ("? example.com", "example%2Ecom"),
            ("javascript:alert(1)", "javascript%3Aalert%281%29"),
            ("me@example.com", "me%40example%2Ecom"),
        ] {
            assert_eq!(to_url(input), format!("https://duckduckgo.com/?q={query}"), "input: {input:?}");
        }
    }

    #[test]
    fn web_urls() {
        assert!(is_web("https://a.example") && is_web("HTTP://a.example"));
        for bad in ["javascript:alert(1)", "file:///C:/x", "data:text/html,x", "https:", "", "é"] {
            assert!(!is_web(bad), "{bad}");
        }
    }
}
