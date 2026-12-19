use crate::config::{
    app_data_dir, builtin_presets, discover_legacy_config_path, migrate_legacy_config,
    save_config_atomic,
};
use crate::db::HistoryDb;
use crate::executor::{
    execute_plans, plan_folders, test_file_against_rules, undo_batch, undo_single_operation,
};
use crate::models::{
    AppConfig, DashboardStats, ExecutionSummary, HistoryBatch, HistoryOperation, PlannedAction,
    Rule, RuleConflict, RulePreset, RuleTestResult, UndoSummary, WatcherStatus,
};
use crate::rules::detect_rule_conflicts;
use crate::watcher::WatcherManager;
use std::path::Path;
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_notification::NotificationExt;
use uuid::Uuid;

pub struct AppState {
    pub config: Arc<RwLock<AppConfig>>,
    pub db: Arc<HistoryDb>,
    pub watcher: Arc<WatcherManager>,
    pub migrated_from_legacy: bool,
}

#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> Result<AppConfig, String> {
    state
        .config
        .read()
        .map(|c| c.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn was_migrated_from_legacy(state: State<'_, AppState>) -> bool {
    state.migrated_from_legacy
}

#[tauri::command]
pub fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    new_config: AppConfig,
) -> Result<AppConfig, String> {
    // Sync Windows startup registry via tauri-plugin-autostart
    let autostart = app.autolaunch();
    if new_config.start_on_boot {
        let _ = autostart.enable();
    } else {
        let _ = autostart.disable();
    }

    save_config_atomic(&new_config)?;
    {
        let mut guard = state.config.write().map_err(|e| e.to_string())?;
        *guard = new_config.clone();
    }

    // Live-reload watcher and window appearance immediately so changes take effect without restarting!
    crate::apply_native_appearance(&app, &new_config.theme, new_config.vibrancy_enabled);
    let _ = state.watcher.reload(&app, &new_config, state.db.clone());
    let _ = app.emit("fsp://config-updated", &new_config);
    Ok(new_config)
}

#[tauri::command]
pub fn import_legacy_config_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<AppConfig, String> {
    let target_path = match path {
        Some(p) if !p.trim().is_empty() => std::path::PathBuf::from(p),
        _ => discover_legacy_config_path()
            .ok_or_else(|| "No legacy config.json found in workspace".to_string())?,
    };
    let migrated = migrate_legacy_config(&target_path)?;
    save_config(app, state, migrated)
}

#[tauri::command]
pub fn get_presets() -> Vec<RulePreset> {
    builtin_presets()
}

#[tauri::command]
pub fn apply_preset(
    app: AppHandle,
    state: State<'_, AppState>,
    preset_id: String,
) -> Result<AppConfig, String> {
    let preset = builtin_presets()
        .into_iter()
        .find(|p| p.id == preset_id)
        .ok_or_else(|| format!("Preset '{}' not found", preset_id))?;

    let mut cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    // Insert preset rules at the top (high priority) with fresh IDs
    let mut new_rules = Vec::new();
    for mut rule in preset.rules {
        rule.id = Uuid::new_v4().to_string();
        new_rules.push(rule);
    }
    new_rules.extend(cfg.rules);
    cfg.rules = new_rules;

    save_config(app, state, cfg)
}

#[tauri::command]
pub fn export_rules_json(state: State<'_, AppState>) -> Result<String, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?;
    serde_json::to_string_pretty(&cfg.rules).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_rules_json(
    app: AppHandle,
    state: State<'_, AppState>,
    json: String,
    replace: bool,
) -> Result<AppConfig, String> {
    let mut imported: Vec<Rule> =
        serde_json::from_str(&json).map_err(|e| format!("Invalid rules JSON: {}", e))?;
    for r in &mut imported {
        r.id = Uuid::new_v4().to_string();
    }
    let mut cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    if replace {
        cfg.rules = imported;
    } else {
        cfg.rules.extend(imported);
    }
    save_config(app, state, cfg)
}

#[tauri::command]
pub fn get_rule_conflicts(state: State<'_, AppState>) -> Result<Vec<RuleConflict>, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?;
    Ok(detect_rule_conflicts(&cfg.rules))
}

#[tauri::command]
pub fn get_watcher_status(state: State<'_, AppState>) -> WatcherStatus {
    state.watcher.status()
}

#[tauri::command]
pub fn start_watcher(app: AppHandle, state: State<'_, AppState>) -> Result<WatcherStatus, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    state.watcher.start(&app, &cfg, state.db.clone())
}

#[tauri::command]
pub fn stop_watcher(app: AppHandle, state: State<'_, AppState>) -> WatcherStatus {
    state.watcher.stop(&app)
}

#[tauri::command]
pub fn pause_watcher(
    app: AppHandle,
    state: State<'_, AppState>,
    minutes: Option<i64>,
) -> WatcherStatus {
    state.watcher.pause(&app, minutes)
}

#[tauri::command]
pub fn resume_watcher(app: AppHandle, state: State<'_, AppState>) -> WatcherStatus {
    state.watcher.resume(&app)
}

#[tauri::command]
pub async fn preview_sort(
    state: State<'_, AppState>,
    folder_id: Option<String>,
) -> Result<Vec<PlannedAction>, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    tokio::task::spawn_blocking(move || plan_folders(&cfg, folder_id.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn execute_sort(
    app: AppHandle,
    state: State<'_, AppState>,
    plans: Vec<PlannedAction>,
) -> Result<ExecutionSummary, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    let db = state.db.clone();
    let notify = cfg.notifications_enabled;

    let summary =
        tokio::task::spawn_blocking(move || execute_plans(&plans, &cfg, &db, "dry_run_apply"))
            .await
            .map_err(|e| e.to_string())?;

    let _ = app.emit("fsp://sort-event", &summary);
    if notify && summary.succeeded > 0 {
        let _ = app
            .notification()
            .builder()
            .title("File Sorter Pro")
            .body(format!("Sorted {} file(s) successfully", summary.succeeded))
            .show();
    }
    Ok(summary)
}

#[tauri::command]
pub async fn sort_now(
    app: AppHandle,
    state: State<'_, AppState>,
    folder_id: Option<String>,
) -> Result<ExecutionSummary, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    let db = state.db.clone();
    let notify = cfg.notifications_enabled;

    let summary = tokio::task::spawn_blocking(move || {
        let plans = plan_folders(&cfg, folder_id.as_deref());
        execute_plans(&plans, &cfg, &db, "manual")
    })
    .await
    .map_err(|e| e.to_string())?;

    let _ = app.emit("fsp://sort-event", &summary);
    if notify && summary.succeeded > 0 {
        let _ = app
            .notification()
            .builder()
            .title("File Sorter Pro")
            .body(format!("Sorted {} file(s) successfully", summary.succeeded))
            .show();
    }
    Ok(summary)
}

#[tauri::command]
pub async fn test_file(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<RuleTestResult, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    tokio::task::spawn_blocking(move || test_file_against_rules(Path::new(&file_path), &cfg, None))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_dashboard_stats(state: State<'_, AppState>) -> Result<DashboardStats, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?;
    let active_rules = cfg.rules.iter().filter(|r| r.enabled).count();
    let active_folders = cfg.watched_folders.iter().filter(|f| f.enabled).count();
    state.db.get_dashboard_stats(active_rules, active_folders)
}

#[tauri::command]
pub fn query_history(
    state: State<'_, AppState>,
    search: Option<String>,
    rule_name: Option<String>,
    status: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<Vec<HistoryOperation>, String> {
    state.db.query_operations(
        search.as_deref(),
        rule_name.as_deref(),
        status.as_deref(),
        limit.unwrap_or(100),
        offset.unwrap_or(0),
    )
}

#[tauri::command]
pub fn query_batches(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<HistoryBatch>, String> {
    state.db.query_batches(limit.unwrap_or(30))
}

#[tauri::command]
pub fn undo_operation(
    app: AppHandle,
    state: State<'_, AppState>,
    op_id: String,
) -> Result<UndoSummary, String> {
    let watcher = state.watcher.clone();
    let res = undo_single_operation(&op_id, &state.db, |restored_path| {
        watcher.mark_undo_cooldown(restored_path);
    })?;
    let _ = app.emit("fsp://history-updated", ());
    Ok(res)
}

#[tauri::command]
pub fn undo_batch_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    batch_id: String,
) -> Result<UndoSummary, String> {
    let watcher = state.watcher.clone();
    let res = undo_batch(&batch_id, &state.db, |restored_path| {
        watcher.mark_undo_cooldown(restored_path);
    })?;
    let _ = app.emit("fsp://history-updated", ());
    Ok(res)
}

#[tauri::command]
pub fn clear_history(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_history()?;
    let _ = app.emit("fsp://history-updated", ());
    Ok(())
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    #[cfg(windows)]
    {
        if p.is_file() {
            std::process::Command::new("explorer")
                .args(["/select,", &path])
                .spawn()
                .map_err(|e| e.to_string())?;
        } else if p.is_dir() {
            std::process::Command::new("explorer")
                .arg(&path)
                .spawn()
                .map_err(|e| e.to_string())?;
        } else if let Some(parent) = p.parent().filter(|pp| pp.is_dir()) {
            std::process::Command::new("explorer")
                .arg(parent)
                .spawn()
                .map_err(|e| e.to_string())?;
        } else {
            return Err(format!("Path does not exist: {}", path));
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = p;
        Err("Only supported on Windows".into())
    }
}

#[tauri::command]
pub fn apply_window_appearance(
    app: AppHandle,
    theme: String,
    vibrancy_enabled: bool,
) -> Result<(), String> {
    crate::apply_native_appearance(&app, &theme, vibrancy_enabled);
    Ok(())
}

#[tauri::command]
pub fn open_app_data_dir() -> Result<String, String> {
    let dir = app_data_dir();
    let dir_str = dir.to_string_lossy().to_string();
    let _ = reveal_in_explorer(dir_str.clone());
    Ok(dir_str)
}
