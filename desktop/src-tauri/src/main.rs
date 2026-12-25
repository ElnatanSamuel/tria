#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex},
};
use tauri::{AppHandle, Manager, State, ipc::Channel};
use tauri_plugin_dialog::DialogExt;

struct WorkerHandle {
    child: Mutex<Child>,
    stdin: Arc<Mutex<Option<ChildStdin>>>,
}

#[derive(Default)]
struct Engine(Mutex<HashMap<u32, Arc<WorkerHandle>>>);

static SIDEBAR_SEQ: AtomicU64 = AtomicU64::new(0);

fn lock_engine(engine: &Engine) -> std::sync::MutexGuard<'_, HashMap<u32, Arc<WorkerHandle>>> {
    engine.0.lock().unwrap_or_else(|e| e.into_inner())
}

fn stop(engine: &Engine) {
    let workers = std::mem::take(&mut *lock_engine(engine));
    for (_, handle) in &workers {
        drop(handle.stdin.lock().unwrap_or_else(|e| e.into_inner()).take());
    }
    let threads: Vec<_> = workers
        .into_values()
        .map(|handle| std::thread::spawn(move || stop_worker(handle)))
        .collect();
    for t in threads {
        let _ = t.join();
    }
}

#[tauri::command]
fn close_worker(engine: State<Engine>, worker: u32) {
    let handle = lock_engine(&engine).remove(&worker);
    if let Some(handle) = handle {
        std::thread::spawn(move || stop_worker(handle));
    }
}

fn stop_worker(handle: Arc<WorkerHandle>) {
    drop(handle.stdin.lock().unwrap_or_else(|e| e.into_inner()).take());
    let mut child = handle.child.lock().unwrap_or_else(|e| e.into_inner());
    for _ in 0..30 {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[tauri::command]
async fn open_project(app: AppHandle, engine: State<'_, Engine>, target: String, path: Option<String>, events: Channel<Value>) -> Result<bool,String> {
    let demo = target == "demo";
    let dir = if demo {std::env::temp_dir()} else if target == "chat" {
        let chat = app.path().app_data_dir().map_err(|e|e.to_string())?.join("Local chats");
        std::fs::create_dir_all(&chat).map_err(|e|e.to_string())?;
        chat
    } else if target == "path" {
        let p = std::path::PathBuf::from(path.ok_or("Missing project path")?)
            .canonicalize()
            .map_err(|_| "Project folder not found".to_string())?;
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
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if demo {command.arg("--demo");} else if target=="chat" {command.args(["--desktop-worker","--local-chat"]);}
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let worker = events.id();
    let mut child=command.spawn().map_err(|e|format!("Cannot start Tria engine: {e}"))?;
    if !demo && target != "chat" {
        let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
        let _ = events.send(json!({"type":"projectPath","path":dir.to_string_lossy().into_owned(),"name":name}));
    }
    let stdout = child.stdout.take().ok_or("Could not attach worker stdout")?;
    let stderr = child.stderr.take();
    let stdin = Arc::new(Mutex::new(child.stdin.take()));
    let stderr_tail = Arc::new(Mutex::new(VecDeque::<String>::with_capacity(8)));
    if let Some(err_stream) = stderr {
        let tail = Arc::clone(&stderr_tail);
        std::thread::spawn(move || {
            for line in BufReader::new(err_stream).lines().map_while(Result::ok) {
                let mut buf = tail.lock().unwrap_or_else(|e| e.into_inner());
                if buf.len() >= 8 { buf.pop_front(); }
                buf.push_back(line);
            }
        });
    }
    let handle = Arc::new(WorkerHandle { child: Mutex::new(child), stdin });
    if let Some(prev) = lock_engine(&engine).insert(worker, handle) {
        std::thread::spawn(move || stop_worker(prev));
    }
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(event)=serde_json::from_str(&line) {
                if events.send(event).is_err() {break;}
            }
        }
        let detail = {
            let buf = stderr_tail.lock().unwrap_or_else(|e| e.into_inner());
            buf.iter().cloned().collect::<Vec<_>>().join(" ").trim().to_string()
        };
        let payload = if detail.is_empty() {
            json!({"type":"offline"})
        } else {
            let clipped: String = detail.chars().take(400).collect();
            json!({"type":"offline","detail":clipped})
        };
        let _ = events.send(payload);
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
async fn request(engine: State<'_, Engine>, worker: u32, message: Value) -> Result<(),String>{
    let stdin = lock_engine(&engine)
        .get(&worker)
        .map(|h| Arc::clone(&h.stdin))
        .ok_or("Open a project first")?;
    let serialized = serde_json::to_string(&message).map_err(|e| e.to_string())?;
    let mut guard = stdin.lock().map_err(|_| "Worker input unavailable".to_string())?;
    let input = guard.as_mut().ok_or("Open a project first")?;
    writeln!(input, "{serialized}").map_err(|e| e.to_string())
}

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let raw = std::path::PathBuf::from(&path);
    if !raw.is_absolute() {
        return Err("Invalid folder path".into());
    }
    let target = raw.canonicalize().map_err(|_| "Folder not found".to_string())?;
    if !target.is_dir() {
        return Err("Folder not found".into());
    }
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg("-R").arg("--").arg(&target).status();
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
    let seq = SIDEBAR_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!("sidebar.{}.{seq}.tmp", std::process::id()));
    let target = dir.join("sidebar.json");
    let contents = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    if let Err(e) = std::fs::rename(&tmp, &target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    Ok(())
}

#[tauri::command]
fn task_attention(window: tauri::WebviewWindow) {
    if !window.is_focused().unwrap_or(true) {
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
    }
}

fn main(){
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Engine::default())
        .invoke_handler(tauri::generate_handler![open_project,request,task_attention,close_worker,choose_attachments,reveal_path,load_sidebar,save_sidebar])
        .build(tauri::generate_context!()).expect("Tria Desktop initialization failed")
        .run(|app,event| if matches!(event,tauri::RunEvent::Exit){stop(&app.state::<Engine>())});
}
