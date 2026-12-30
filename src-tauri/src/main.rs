// Beatnova desktop shell (Tauri v2). The whole app is the web frontend in
// ../src — this binary just hosts it in a native window. Native features
// (global media keys, Discord Rich Presence, file associations) land here
// as Tauri commands in later versions; see docs/desktop.md.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running Beatnova");
}
