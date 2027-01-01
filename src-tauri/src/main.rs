// Loptune desktop shell (Tauri v2). The whole app is the web frontend in
// ../src — this binary just hosts it in a native window, plus one command:
//
// `ytm_fetch` is the desktop transport for YouTube Music (Innertube).
// It exists because tauri-plugin-http cannot carry the headers Innertube
// needs: its JS wraps init headers in `new Headers()` + `new Request()`
// inside WebView2, which silently strip forbidden headers (User-Agent,
// Origin, Referer, Cookie), and reqwest then sends no User-Agent at all.
// YouTube bot-checks those requests, which is why desktop playback used
// to fall back to 30-second previews. Here headers arrive as a plain
// JSON array via invoke and are set verbatim in Rust. Hosts are
// allowlisted in Rust (not just in capabilities) so the command can
// never become a general-purpose proxy.
//
// `ytm_fetch_binary` is the same transport for song bytes: offline
// downloads fetch a googlevideo stream in Range chunks (real progress,
// stop between chunks) and the bytes come back base64, because the
// text body above would mangle audio. The frontend keeps them in the
// app's own storage; nothing is written to the user's files here.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod rpc;

use serde::Serialize;
use std::time::Duration;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct YtmResponse {
    status: u16,
    status_text: String,
    url: String,
    headers: Vec<(String, String)>,
    body: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct YtmBinaryResponse {
    status: u16,
    status_text: String,
    url: String,
    headers: Vec<(String, String)>,
    body_base64: String,
}

fn host_allowed(host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    host == "youtubei.googleapis.com"
        || host == "youtube.com"
        || host.ends_with(".youtube.com")
        || host == "googlevideo.com"
        || host.ends_with(".googlevideo.com")
        || host == "ytimg.com"
        || host.ends_with(".ytimg.com")
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    // Small self-contained decoder: bodies are JSON in practice, binary
    // is only a safety net, so no extra dependency for this.
    let mut table = [255u8; 256];
    for (i, c) in b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
        .iter()
        .enumerate()
    {
        table[*c as usize] = i as u8;
    }
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits = 0;
    for &byte in input.as_bytes() {
        if byte == b'=' || byte.is_ascii_whitespace() {
            continue;
        }
        let value = table[byte as usize];
        if value == 255 {
            return Err("invalid base64 request body".into());
        }
        acc = (acc << 6) | value as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    Ok(out)
}


fn encode_base64(input: &[u8]) -> String {
    // Companion to decode_base64 above: no extra dependency for this.
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { TABLE[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[n as usize & 63] as char } else { '=' });
    }
    out
}

/// Fetch a YouTube Music / googlevideo URL from Rust with verbatim
/// headers. `probe` returns status/headers only and drops the body
/// unread, so checking a stream URL never downloads the song.
#[tauri::command]
async fn ytm_fetch(
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
    body_base64: Option<String>,
    probe: bool,
) -> Result<YtmResponse, String> {
    let parsed = reqwest::Url::parse(&url).map_err(|e| format!("bad url: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("ytm_fetch: https only".into());
    }
    let host = parsed.host_str().unwrap_or_default().to_string();
    if !host_allowed(&host) {
        return Err(format!("ytm_fetch: host not allowed: {host}"));
    }
    let method = reqwest::Method::from_bytes(method.as_bytes())
        .map_err(|_| format!("ytm_fetch: bad method {method}"))?;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| e.to_string())?;
    let mut request = client.request(method, parsed);
    for (name, value) in &headers {
        // Host/Content-Length are reqwest's to set; everything else,
        // including User-Agent/Origin/Referer/Cookie, goes out verbatim.
        if name.eq_ignore_ascii_case("host") || name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        request = request.header(name.as_str(), value.as_str());
    }
    if let Some(text) = body {
        request = request.body(text);
    } else if let Some(encoded) = body_base64 {
        request = request.body(decode_base64(&encoded)?);
    }

    let response = request.send().await.map_err(|e| {
        // Keep the message useful for Settings > Diagnostics without
        // leaking the full URL (stream URLs carry expiring signatures).
        format!("ytm_fetch: {} request failed: {}", host, e.without_url())
    })?;
    let status = response.status();
    let final_url = response.url().to_string();
    let response_headers = response
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            value
                .to_str()
                .ok()
                .map(|v| (name.as_str().to_string(), v.to_string()))
        })
        .collect();
    let body = if probe {
        String::new() // drop response unread: status is the whole answer
    } else {
        response
            .text()
            .await
            .map_err(|e| format!("ytm_fetch: reading body failed: {}", e.without_url()))?
    };
    Ok(YtmResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or_default().to_string(),
        url: final_url,
        headers: response_headers,
        body,
    })
}

/// Fetch one Range of a song as bytes, for offline downloads. GET
/// only, same host allowlist as `ytm_fetch`; the frontend asks chunk
/// by chunk, so one call never carries a whole song and cancelling
/// only has to wait for the chunk in flight.
#[tauri::command]
async fn ytm_fetch_binary(
    url: String,
    headers: Vec<(String, String)>,
) -> Result<YtmBinaryResponse, String> {
    let parsed = reqwest::Url::parse(&url).map_err(|e| format!("bad url: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("ytm_fetch_binary: https only".into());
    }
    let host = parsed.host_str().unwrap_or_default().to_string();
    if !host_allowed(&host) {
        return Err(format!("ytm_fetch_binary: host not allowed: {host}"));
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| e.to_string())?;
    let mut request = client.get(parsed);
    for (name, value) in &headers {
        if name.eq_ignore_ascii_case("host") || name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        request = request.header(name.as_str(), value.as_str());
    }
    let response = request.send().await.map_err(|e| {
        format!("ytm_fetch_binary: {} request failed: {}", host, e.without_url())
    })?;
    let status = response.status();
    let final_url = response.url().to_string();
    let response_headers = response
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            value
                .to_str()
                .ok()
                .map(|v| (name.as_str().to_string(), v.to_string()))
        })
        .collect();
    let bytes = response.bytes().await.map_err(|e| {
        format!("ytm_fetch_binary: reading body failed: {}", e.without_url())
    })?;
    Ok(YtmBinaryResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or_default().to_string(),
        url: final_url,
        headers: response_headers,
        body_base64: encode_base64(&bytes),
    })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![ytm_fetch, ytm_fetch_binary, rpc::rpc_set, rpc::rpc_clear, rpc::rpc_status])
        .run(tauri::generate_context!())
        .expect("error while running Loptune");
}
