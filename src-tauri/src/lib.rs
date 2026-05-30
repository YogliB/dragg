use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_shell::ShellExt;

pub struct RunHandles(pub Mutex<HashMap<String, tauri_plugin_shell::process::CommandChild>>);

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct StartRunArgs {
    pub run_id: String,
    pub task_id: String,
    pub agent_binary: String,
    pub agent_args: Vec<String>,
    pub cwd: String,
}

#[derive(Debug, serde::Serialize)]
pub struct StartRunResult {
    pub pid: u32,
}

#[tauri::command]
async fn start_run(
    args: StartRunArgs,
    app: AppHandle,
    handles: State<'_, RunHandles>,
) -> Result<StartRunResult, String> {
    let shell = app.shell();

    let mut cmd = shell
        .command(&args.agent_binary)
        .args(&args.agent_args)
        .current_dir(&args.cwd);

    let (mut rx, child) = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn '{}': {}", args.agent_binary, e))?;

    let pid = child.pid();

    {
        let mut map = handles.0.lock().unwrap();
        map.insert(args.run_id.clone(), child);
    }

    let run_id = args.run_id.clone();
    let app_handle = app.clone();

    tauri::async_runtime::spawn(async move {
        use tauri_plugin_shell::process::CommandEvent;

        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let text = String::from_utf8_lossy(&bytes).to_string();
                    let _ = app_handle.emit(&format!("run-chunk-{}", run_id), &text);
                }
                CommandEvent::Stderr(bytes) => {
                    let text = String::from_utf8_lossy(&bytes).to_string();
                    let _ = app_handle.emit(&format!("run-chunk-{}", run_id), &text);
                }
                CommandEvent::Terminated(payload) => {
                    let status = if payload.code.unwrap_or(1) == 0 {
                        "completed"
                    } else {
                        "failed"
                    };
                    let _ = app_handle.emit(
                        &format!("run-terminated-{}", run_id),
                        serde_json::json!({
                            "run_id": run_id,
                            "status": status,
                            "code": payload.code,
                        }),
                    );
                    let mut map = app_handle
                        .state::<RunHandles>()
                        .0
                        .lock()
                        .unwrap();
                    map.remove(&run_id);
                    break;
                }
                _ => {}
            }
        }
    });

    Ok(StartRunResult { pid })
}

#[tauri::command]
async fn stop_run(
    run_id: String,
    handles: State<'_, RunHandles>,
) -> Result<(), String> {
    let mut map = handles.0.lock().unwrap();
    if let Some(child) = map.remove(&run_id) {
        child.kill().map_err(|e| format!("kill failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn active_run_ids(handles: State<'_, RunHandles>) -> Result<Vec<String>, String> {
    let map = handles.0.lock().unwrap();
    Ok(map.keys().cloned().collect())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .manage(RunHandles(Mutex::new(HashMap::new())))
        .invoke_handler(tauri::generate_handler![
            start_run,
            stop_run,
            active_run_ids,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
