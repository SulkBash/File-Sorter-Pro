use crate::db::HistoryDb;
use crate::executor::{
    execute_plans, is_file_locked_by_other_process, plan_folders, test_file_against_rules,
};
use crate::models::{AppConfig, WatcherStatus};
use crate::rules::matching_ignore_pattern;
use chrono::{DateTime, Duration as ChronoDuration, Local};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::mpsc;

fn normalize_key(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        s.to_lowercase().replace('/', "\\")
    }
    #[cfg(not(windows))]
    {
        s
    }
}

/// Checks if a file has finished writing:
/// 1) Size remains unchanged across two consecutive polls, AND
/// 2) No other process holds ANY handle to the file (`share_mode(0)` exclusive probe on Windows).
async fn wait_until_file_stable(path: &Path, delay_ms: u64) -> bool {
    let poll_ms = delay_ms.clamp(200, 5000);
    let max_attempts = 150;
    let mut prev_size: Option<u64> = None;
    let mut stable_streak: u8 = 0;

    for _ in 0..max_attempts {
        tokio::time::sleep(Duration::from_millis(poll_ms)).await;

        let Ok(meta) = std::fs::metadata(path) else {
            return false; // file vanished or was renamed away (e.g. .crdownload -> final)
        };
        if !meta.is_file() {
            return false;
        }

        let current_size = meta.len();
        if prev_size == Some(current_size) {
            stable_streak = stable_streak.saturating_add(1);
        } else {
            prev_size = Some(current_size);
            stable_streak = 0;
        }

        if stable_streak >= 2 && !is_file_locked_by_other_process(path) {
            return true;
        }
    }
    false
}

struct WatcherInner {
    watcher: Option<RecommendedWatcher>,
    running: bool,
    paused_until: Option<DateTime<Local>>,
    active_paths: Vec<String>,
    errors: Vec<String>,
}

pub struct WatcherManager {
    inner: Mutex<WatcherInner>,
    undo_cooldown: Arc<Mutex<HashMap<String, Instant>>>,
    event_tx: mpsc::UnboundedSender<PathBuf>,
}

impl WatcherManager {
    pub fn new(
        app: AppHandle,
        config: Arc<RwLock<AppConfig>>,
        db: Arc<HistoryDb>,
    ) -> Arc<Self> {
        let (event_tx, mut event_rx) = mpsc::unbounded_channel::<PathBuf>();
        let undo_cooldown: Arc<Mutex<HashMap<String, Instant>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let in_flight: Arc<Mutex<HashSet<String>>> = Arc::new(Mutex::new(HashSet::new()));

        let manager = Arc::new(Self {
            inner: Mutex::new(WatcherInner {
                watcher: None,
                running: false,
                paused_until: None,
                active_paths: Vec::new(),
                errors: Vec::new(),
            }),
            undo_cooldown: undo_cooldown.clone(),
            event_tx,
        });

        let mgr_weak = Arc::downgrade(&manager);

        // Async event processing loop (never blocks OS watcher thread!)
        tauri::async_runtime::spawn(async move {
            while let Some(path) = event_rx.recv().await {
                let Some(mgr) = mgr_weak.upgrade() else {
                    break;
                };

                if !mgr.is_effectively_running() {
                    continue;
                }

                let key = normalize_key(&path);

                // Short-circuit globally ignored files (e.g. *.crdownload, *.part, desktop.ini)
                // BEFORE entering the stability polling loop so 10GB browser downloads waste zero CPU.
                if let Some(fname) = path.file_name().map(|s| s.to_string_lossy().to_string()) {
                    if let Ok(cfg) = config.read() {
                        if matching_ignore_pattern(&fname, &cfg.global_ignore_patterns).is_some() {
                            continue;
                        }
                    }
                }

                // Skip if recently restored via Undo
                if mgr.is_in_undo_cooldown(&key) {
                    continue;
                }

                // Deduplicate concurrent events for the same file
                {
                    let mut inflight = in_flight.lock().unwrap();
                    if inflight.contains(&key) {
                        continue;
                    }
                    inflight.insert(key.clone());
                }

                let cfg_arc = config.clone();
                let db_arc = db.clone();
                let app_clone = app.clone();
                let inflight_clone = in_flight.clone();
                let mgr_clone = mgr.clone();

                tokio::spawn(async move {
                    let delay_ms = cfg_arc
                        .read()
                        .map(|c| c.stability_delay_ms)
                        .unwrap_or(800);

                    let stable = wait_until_file_stable(&path, delay_ms).await;

                    if stable && mgr_clone.is_effectively_running() && !mgr_clone.is_in_undo_cooldown(&key) {
                        let cfg_snapshot = cfg_arc.read().map(|c| c.clone()).ok();
                        if let Some(cfg) = cfg_snapshot {
                            // Find owning watched folder
                            let matching_folder = cfg.watched_folders.iter().find(|wf| {
                                if !wf.enabled {
                                    return false;
                                }
                                let wf_key = normalize_key(Path::new(&wf.path));
                                if wf.recursive {
                                    key.starts_with(&wf_key)
                                } else {
                                    path.parent()
                                        .map(|p| normalize_key(p) == wf_key)
                                        .unwrap_or(false)
                                }
                            });

                            if let Some(folder) = matching_folder.cloned() {
                                let path_c = path.clone();
                                let db_c = db_arc.clone();
                                let notify_enabled = cfg.notifications_enabled;

                                // Offload hashing, MIME inspection, and cross-drive moves to blocking pool
                                // so 10GB+ transfers never stall Tokio async workers.
                                let summary_opt = tokio::task::spawn_blocking(move || {
                                    let res = test_file_against_rules(&path_c, &cfg, Some(&folder)).ok()?;
                                    let plan = res.matched_plan?;
                                    Some(execute_plans(&[plan], &cfg, &db_c, "watcher"))
                                })
                                .await
                                .ok()
                                .flatten();

                                if let Some(summary) = summary_opt {
                                    if summary.succeeded > 0 || summary.failed > 0 {
                                        let _ = app_clone.emit("fsp://sort-event", &summary);
                                        if notify_enabled && summary.succeeded > 0 {
                                            if let Some(op) = summary.operations.first() {
                                                let _ = app_clone
                                                    .notification()
                                                    .builder()
                                                    .title("File Sorter Pro")
                                                    .body(format!(
                                                        "{} → {}",
                                                        op.file_name, op.rule_name
                                                    ))
                                                    .show();
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if let Ok(mut set) = inflight_clone.lock() {
                        set.remove(&key);
                    }
                });
            }
        });

        manager
    }

    /// Suppress watcher re-sorting for `path` for 15 seconds (called before Undo restores a file).
    pub fn mark_undo_cooldown(&self, path: &Path) {
        let key = normalize_key(path);
        if let Ok(mut map) = self.undo_cooldown.lock() {
            let now = Instant::now();
            map.retain(|_, exp| *exp > now);
            map.insert(key, now + Duration::from_secs(15));
        }
    }

    fn is_in_undo_cooldown(&self, key: &str) -> bool {
        if let Ok(mut map) = self.undo_cooldown.lock() {
            let now = Instant::now();
            map.retain(|_, exp| *exp > now);
            return map.contains_key(key);
        }
        false
    }

    pub fn is_effectively_running(&self) -> bool {
        let Ok(mut inner) = self.inner.lock() else {
            return false;
        };
        if !inner.running {
            return false;
        }
        if let Some(until) = inner.paused_until {
            if Local::now() >= until {
                inner.paused_until = None;
                return true;
            }
            return false;
        }
        true
    }

    pub fn status(&self) -> WatcherStatus {
        let mut inner = self.inner.lock().unwrap();
        if let Some(until) = inner.paused_until {
            if Local::now() >= until {
                inner.paused_until = None;
            }
        }
        WatcherStatus {
            running: inner.running,
            paused_until: inner
                .paused_until
                .map(|dt| dt.format("%H:%M:%S").to_string()),
            watched_count: inner.active_paths.len(),
            active_paths: inner.active_paths.clone(),
            errors: inner.errors.clone(),
        }
    }

    pub fn start(
        &self,
        app: &AppHandle,
        config: &AppConfig,
        db: Arc<HistoryDb>,
    ) -> Result<WatcherStatus, String> {
        let tx = self.event_tx.clone();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(event) = res {
                // Capture Create, Rename/Move (browser .crdownload -> final!), and Data Modify
                let relevant = matches!(
                    event.kind,
                    EventKind::Create(_) | EventKind::Modify(_)
                );
                if relevant {
                    for p in event.paths {
                        let _ = tx.send(p);
                    }
                }
            }
        })
        .map_err(|e| format!("Failed creating filesystem watcher: {}", e))?;

        let mut active_paths = Vec::new();
        let mut errors = Vec::new();
        let mut folders_to_initial_sort = Vec::new();

        for wf in &config.watched_folders {
            if !wf.enabled {
                continue;
            }
            let p = Path::new(&wf.path);
            if !p.is_dir() {
                errors.push(format!("Folder not found: {}", wf.path));
                continue;
            }
            let mode = if wf.recursive {
                RecursiveMode::Recursive
            } else {
                RecursiveMode::NonRecursive
            };
            match watcher.watch(p, mode) {
                Ok(_) => {
                    active_paths.push(wf.path.clone());
                    if wf.sort_existing_on_start {
                        folders_to_initial_sort.push(wf.id.clone());
                    }
                }
                Err(e) => {
                    errors.push(format!("Could not watch '{}': {}", wf.path, e));
                }
            }
        }

        {
            let mut inner = self.inner.lock().unwrap();
            inner.watcher = Some(watcher);
            inner.running = true;
            inner.paused_until = None;
            inner.active_paths = active_paths;
            inner.errors = errors;
        }

        let status = self.status();
        let _ = app.emit("fsp://watcher-status", &status);

        // Run initial sort asynchronously for folders with sort_existing_on_start enabled
        if !folders_to_initial_sort.is_empty() {
            let cfg_clone = config.clone();
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                for folder_id in folders_to_initial_sort {
                    let plans = plan_folders(&cfg_clone, Some(&folder_id));
                    if !plans.is_empty() {
                        let summary = execute_plans(&plans, &cfg_clone, &db, "startup_scan");
                        if summary.succeeded > 0 || summary.failed > 0 {
                            let _ = app_clone.emit("fsp://sort-event", &summary);
                            if cfg_clone.notifications_enabled && summary.succeeded > 0 {
                                let _ = app_clone
                                    .notification()
                                    .builder()
                                    .title("File Sorter Pro")
                                    .body(format!(
                                        "Organized {} existing file(s) automatically",
                                        summary.succeeded
                                    ))
                                    .show();
                            }
                        }
                    }
                }
            });
        }

        Ok(status)
    }

    pub fn stop(&self, app: &AppHandle) -> WatcherStatus {
        {
            let mut inner = self.inner.lock().unwrap();
            inner.watcher = None;
            inner.running = false;
            inner.paused_until = None;
            inner.active_paths.clear();
        }
        let status = self.status();
        let _ = app.emit("fsp://watcher-status", &status);
        status
    }

    pub fn reload(
        &self,
        app: &AppHandle,
        config: &AppConfig,
        db: Arc<HistoryDb>,
    ) -> Result<WatcherStatus, String> {
        let was_running = self.inner.lock().unwrap().running;
        if was_running {
            self.stop(app);
            // Reload without re-triggering startup scan unexpectedly by passing config as-is
            // only start watcher hooks
            let mut cfg_no_scan = config.clone();
            for wf in &mut cfg_no_scan.watched_folders {
                wf.sort_existing_on_start = false;
            }
            return self.start(app, &cfg_no_scan, db);
        }
        Ok(self.status())
    }

    pub fn pause(&self, app: &AppHandle, minutes: Option<i64>) -> WatcherStatus {
        {
            let mut inner = self.inner.lock().unwrap();
            if inner.running {
                let dur = minutes.unwrap_or(60 * 24 * 365);
                inner.paused_until = Some(Local::now() + ChronoDuration::minutes(dur));
            }
        }
        let status = self.status();
        let _ = app.emit("fsp://watcher-status", &status);
        status
    }

    pub fn resume(&self, app: &AppHandle) -> WatcherStatus {
        {
            let mut inner = self.inner.lock().unwrap();
            inner.paused_until = None;
        }
        let status = self.status();
        let _ = app.emit("fsp://watcher-status", &status);
        status
    }
}
