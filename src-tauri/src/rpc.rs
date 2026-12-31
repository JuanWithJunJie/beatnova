// Discord Rich Presence over Discord's local IPC pipe, implemented
// directly (no extra crate): frames are [opcode u32 LE][length u32 LE]
// [JSON]. Handshake opcode 0 with the app client ID, then opcode 1
// SET_ACTIVITY commands. The same Discord application as sign-in.
//
// Everything here is best-effort: if Discord is closed or not
// installed, commands return quietly and playback is never blocked.
// The connection is lazy (first rpc_set) and dropped on any write
// error, so the next update reconnects — e.g. after Discord restarts.

use serde_json::{json, Value};
use std::io::{Read, Write};
use std::sync::Mutex;

pub const CLIENT_ID: &str = "1587983244438143059";

#[cfg(windows)]
type Pipe = std::fs::File;
#[cfg(unix)]
type Pipe = std::os::unix::net::UnixStream;

static CONNECTION: Mutex<Option<Pipe>> = Mutex::new(None);
static LAST_ERROR: Mutex<Option<String>> = Mutex::new(None);

fn note_error(message: String) {
    if let Ok(mut slot) = LAST_ERROR.lock() {
        *slot = Some(message);
    }
}

fn connect() -> Result<Pipe, String> {
    // Discord listens on discord-ipc-0..9; first one that opens wins.
    let mut last = String::from("Discord IPC pipe not found (is Discord running?)");
    for index in 0..10 {
        match open_pipe(index) {
            Ok(mut pipe) => {
                let handshake = json!({ "v": 1, "client_id": CLIENT_ID });
                write_frame(&mut pipe, 0, &handshake)?;
                // Drain Discord's replies (READY, SET_ACTIVITY acks) on
                // a side thread so the pipe buffer can never fill up
                // and block a later write.
                if let Ok(mut reader) = clone_pipe(&pipe) {
                    std::thread::spawn(move || {
                        let mut buf = [0u8; 4096];
                        while reader.read(&mut buf).map(|n| n > 0).unwrap_or(false) {}
                    });
                }
                return Ok(pipe);
            }
            Err(err) => last = err,
        }
    }
    Err(last)
}

#[cfg(windows)]
fn open_pipe(index: u32) -> Result<Pipe, String> {
    std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(format!(r"\\.\pipe\discord-ipc-{index}"))
        .map_err(|e| e.to_string())
}

#[cfg(unix)]
fn open_pipe(index: u32) -> Result<Pipe, String> {
    let base = std::env::var("XDG_RUNTIME_DIR")
        .or_else(|_| std::env::var("TMPDIR"))
        .unwrap_or_else(|_| "/tmp".into());
    std::os::unix::net::UnixStream::connect(format!("{base}/discord-ipc-{index}"))
        .map_err(|e| e.to_string())
}

#[cfg(windows)]
fn clone_pipe(pipe: &Pipe) -> std::io::Result<Pipe> {
    pipe.try_clone()
}

#[cfg(unix)]
fn clone_pipe(pipe: &Pipe) -> std::io::Result<Pipe> {
    pipe.try_clone()
}

fn write_frame(pipe: &mut Pipe, opcode: u32, payload: &Value) -> Result<(), String> {
    let body = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let mut frame = Vec::with_capacity(8 + body.len());
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
    frame.extend_from_slice(&body);
    pipe.write_all(&frame)
        .and_then(|()| pipe.flush())
        .map_err(|e| e.to_string())
}

fn send_activity(activity: Option<Value>) -> Result<(), String> {
    let mut slot = CONNECTION.lock().map_err(|_| "rpc lock poisoned")?;
    if slot.is_none() {
        *slot = Some(connect()?);
    }
    let payload = json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": activity },
        "nonce": format!("beatnova-{}", std::process::id()),
    });
    let pipe = slot.as_mut().expect("connected above");
    if let Err(err) = write_frame(pipe, 1, &payload) {
        // Discord went away mid-session: drop the pipe so the next
        // update reconnects instead of writing into the void forever.
        *slot = None;
        return Err(err);
    }
    Ok(())
}

/// Show `activity` (built by src/rpc.js) on the Discord profile.
/// Never errors to the frontend: presence is optional decoration.
#[tauri::command]
pub fn rpc_set(activity: Value) {
    if let Err(err) = send_activity(Some(activity)) {
        note_error(err);
    }
}

/// Remove the presence (paused-out, toggle off, no track, app close).
#[tauri::command]
pub fn rpc_clear() {
    if let Err(err) = send_activity(None) {
        note_error(err);
    }
}

/// Diagnostics: whether we hold a pipe, and the last failure if any.
#[tauri::command]
pub fn rpc_status() -> Value {
    let connected = CONNECTION.lock().map(|slot| slot.is_some()).unwrap_or(false);
    let last_error = LAST_ERROR.lock().ok().and_then(|slot| slot.clone());
    json!({ "connected": connected, "lastError": last_error })
}
