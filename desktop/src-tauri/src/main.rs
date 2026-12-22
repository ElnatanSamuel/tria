#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::{io::{BufRead, BufReader, Write},process::{Child, Command, Stdio},sync::Mutex};
use tauri::{AppHandle, Manager, State, ipc::Channel};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
struct Engine(Mutex<Option<Child>>);
fn stop(engine: &Engine) {
    if let Some(mut child) = engine.0.lock().unwrap().take() {
        drop(child.stdin.take());
        for _ in 0..30 {
            if let Ok(Some(_)) = child.try_wait() {return;}
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[tauri::command]
async fn open_project(app: AppHandle, engine: State<'_, Engine>, target: String, path: Option<String>, events: Channel<Value>) -> Result<bool,String> {
    let demo = target == "demo";
    let dir = if demo {std::env::temp_dir()} else if target == "chat" {
        let chat = app.path().app_data_dir().map_err(|e|e.to_string())?.join("Local chats");
        std::fs::create_dir_all(&chat).map_err(|e|e.to_string())?;
        chat
    } else if target == "path" {
        let p = std::path::PathBuf::from(path.ok_or("Missing project path")?);
        if !p.is_dir() {return Err("Project folder not found".into());}
        p
    } else if target == "folder" {
        let Some(folder) = app.dialog().file().blocking_pick_folder() else {return Ok(false)};
        folder.into_path().map_err(|e|e.to_string())?
    } else {return Err("Unknown workspace".into())};
    let resources = app.path().resource_dir().map_err(|e|e.to_string())?;
    let runtime = std::env::current_exe().map_err(|e|e.to_string())?.with_file_name(if cfg!(windows) {"tria-node.exe"} else {"tria-node"});
    let mut command = Command::new(runtime);
    command.arg(resources.join("resources/engine/worker/main.mjs")).current_dir(&dir)
        .env_remove("NODE_OPTIONS").env_remove("NODE_PATH")
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit());
    if demo {command.arg("--demo");} else if target=="chat" {command.args(["--desktop-worker","--local-chat"]);}
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    stop(&engine);
    let mut child=command.spawn().map_err(|e|format!("Cannot start Tria engine: {e}"))?;
    if !demo && target != "chat" {
        let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
        let _ = events.send(json!({"type":"projectPath","path":dir.to_string_lossy().into_owned(),"name":name}));
    }
    let stdout=child.stdout.take().unwrap();
    *engine.0.lock().unwrap()=Some(child);
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(event)=serde_json::from_str(&line) {
                if events.send(event).is_err() {break;}
            }
        }
        let _=events.send(json!({"type":"offline"}));
    });
    Ok(true)
}

#[tauri::command]
async fn choose_attachments(app: AppHandle) -> Result<Vec<String>,String> {
    app.dialog().file().set_title("Upload file or image").blocking_pick_files()
        .unwrap_or_default().into_iter().map(|file| {
            file.into_path().map(|p|p.to_string_lossy().into_owned()).map_err(|e|e.to_string())
        }).collect()
}

#[tauri::command]
fn request(engine: State<Engine>, message: Value) -> Result<(),String>{
    let mut lock=engine.0.lock().unwrap();
    let input=lock.as_mut().and_then(|c|c.stdin.as_mut()).ok_or("Open a project first")?;
    writeln!(input,"{message}").map_err(|e|e.to_string())
}

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let target = std::path::PathBuf::from(&path);
    if !target.exists() {
        return Err("Folder not found".into());
    }
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg("-R").arg(&target).status();
    #[cfg(target_os = "windows")]
    let status = Command::new("explorer").arg(&target).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = Command::new("xdg-open").arg(&target).status();
    status.map_err(|e| e.to_string()).and_then(|s| {
        if s.success() { Ok(()) } else { Err("Could not open folder".into()) }
    })
}

#[tauri::command]
fn load_sidebar(app: AppHandle) -> Result<Value, String> {
    let file = app.path().app_data_dir().map_err(|e| e.to_string())?.join("sidebar.json");
    match std::fs::read_to_string(file) {
        Ok(raw) => serde_json::from_str(&raw).map_err(|e| e.to_string()),
        Err(_) => Ok(json!({})),
    }
}

#[tauri::command]
fn save_sidebar(app: AppHandle, data: Value) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("sidebar.json"), serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

fn main(){
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Engine::default())
        .invoke_handler(tauri::generate_handler![open_project,request,choose_attachments,reveal_path,load_sidebar,save_sidebar])
        .build(tauri::generate_context!()).expect("Tria Desktop initialization failed")
        .run(|app,event| if matches!(event,tauri::RunEvent::Exit){stop(&app.state::<Engine>())});
}
