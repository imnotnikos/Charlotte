//! Web requests made by the browser itself, using the web client built into Windows.
//! They carry no cookies, and they block, so call them from their own thread.
use windows::{
    Foundation::Uri,
    Storage::Streams::{DataReader, InputStreamOptions},
    Web::Http::{
        Filters::{HttpBaseProtocolFilter, HttpCookieUsageBehavior},
        HttpClient, HttpCompletionOption,
    },
    core::{HSTRING, h},
};

use crate::{
    AnyResult,
    address::{is_web, percent_encode},
};

const MAX_BYTES: usize = 2 * 1024 * 1024;

pub struct Reply {
    /// Where redirects ended up.
    pub url: String,
    pub content_type: String,
    /// Cut off at the limit. The interesting part of a page is at the top.
    pub bytes: Vec<u8>,
}

pub fn get(url: &str) -> AnyResult<Reply> {
    get_up_to(url, MAX_BYTES)
}

pub fn get_up_to(url: &str, limit: usize) -> AnyResult<Reply> {
    if !is_web(url) {
        return Err("Only http and https addresses work here.".into());
    }
    let filter = HttpBaseProtocolFilter::new()?;
    filter.SetAllowUI(false)?;
    filter.SetCookieUsageBehavior(HttpCookieUsageBehavior::NoCookies)?;
    let client = HttpClient::Create(&filter)?;
    let agent = h!("Mozilla/5.0 (compatible; Charlotte)");
    client.DefaultRequestHeaders()?.TryAppendWithoutValidation(h!("User-Agent"), agent)?;

    let uri = Uri::CreateUri(&HSTRING::from(url))?;
    let response = client.GetWithOptionAsync(&uri, HttpCompletionOption::ResponseHeadersRead)?.join()?;
    if !response.IsSuccessStatusCode()? {
        return Err(format!("The site answered with error {}.", response.StatusCode()?.0).into());
    }
    let content = response.Content()?;
    // A missing type comes back as an error, and just means "unknown".
    let content_type = content.Headers()?.ContentType().and_then(|t| t.ToString()).unwrap_or_default().to_string();

    let reader = DataReader::CreateDataReader(&content.ReadAsInputStreamAsync()?.join()?)?;
    reader.SetInputStreamOptions(InputStreamOptions::Partial)?;
    let mut bytes = Vec::new();
    while bytes.len() < limit {
        let count = reader.LoadAsync(64 * 1024)?.join()? as usize;
        if count == 0 {
            break;
        }
        let start = bytes.len();
        bytes.resize(start + count, 0);
        reader.ReadBytes(&mut bytes[start..])?;
    }
    Ok(Reply { url: response.RequestMessage()?.RequestUri()?.AbsoluteUri()?.to_string(), content_type, bytes })
}

pub fn suggestions(query: &str) -> AnyResult<Vec<String>> {
    let reply = get(&format!("https://duckduckgo.com/ac/?q={}&type=list", percent_encode(query)))?;
    let (_, list): (String, Vec<String>) = serde_json::from_slice(&reply.bytes)?;
    Ok(list)
}
