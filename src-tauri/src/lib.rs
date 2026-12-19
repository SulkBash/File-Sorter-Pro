pub mod commands;
pub mod config;
pub mod db;
pub mod executor;
pub mod models;
pub mod rules;
pub mod templates;
pub mod watcher;

use commands::AppState;
use config::{db_file_path, load_or_init_config};
use db::HistoryDb;
use executor::{execute_plans, plan_folders};
use std::sync::{Arc, RwLock};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, Theme, WindowEvent,
};
use tauri_plugin_autostart::MacosLauncher;
use watcher::WatcherManager;

pub fn apply_native_appearance(app: &tauri::AppHandle, theme: &str, vibrancy_enabled: bool) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    let tauri_theme = match theme {
        "dark" => Some(Theme::Dark),
        "light" => Some(Theme::Light),
        _ => None, // System default
    };
    let _ = window.set_theme(tauri_theme);

    #[cfg(windows)]
    {
        if vibrancy_enabled {
            let mica_dark = match theme {
                "dark" => Some(true),
                "light" => Some(false),
                _ => None, // Follow Windows system dark/light mode
            };
            // Applies Windows 11 Mica gracefully (no-op on Windows 10)
            let _ = window_vibrancy::apply_mica(&window, mica_dark);
        } else {
            let _ = window_vibrancy::clear_mica(&window);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = vibrancy_enabled;
    }
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter("file_sorter_pro=info,warn")
        .init();

    let (initial_config, migrated_from_legacy) = load_or_init_config();
    let db = Arc::new(
        HistoryDb::open(&db_file_path()).expect("Failed to open SQLite history database"),
    );

    let start_minimized_arg = std::env::args().any(|a| a == "--minimized");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Focus existing window cleanly when a second instance is launched!
            show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            let handle = app.handle().clone();
            let config_arc = Arc::new(RwLock::new(initial_config.clone()));
            let watcher_mgr = WatcherManager::new(handle.clone(), config_arc.clone(), db.clone());

            app.manage(AppState {
                config: config_arc.clone(),
                db: db.clone(),
                watcher: watcher_mgr.clone(),
                migrated_from_legacy,
            });

            // Build native Windows system tray menu
            let open_item = MenuItem::with_id(app, "open", "Open Dashboard", true, None::<&str>)?;
            let sort_item = MenuItem::with_id(app, "sort_now", "Sort Now", true, None::<&str>)?;
            let start_item = MenuItem::with_id(app, "start", "Start Watching", true, None::<&str>)?;
            let pause_item = MenuItem::with_id(app, "pause_15", "Pause 15 Minutes", true, None::<&str>)?;
            let stop_item = MenuItem::with_id(app, "stop", "Stop Watching", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit File Sorter Pro", true, None::<&str>)?;

            let tray_menu = Menu::with_items(
                app,
                &[
                    &open_item,
                    &PredefinedMenuItem::separator(app)?,
                    &sort_item,
                    &start_item,
                    &pause_item,
                    &stop_item,
                    &PredefinedMenuItem::separator(app)?,
                    &quit_item,
                ],
            )?;

            let tray_icon_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&tray_menu)
                .tooltip("File Sorter Pro")
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "sort_now" => {
                        let app_c = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let state = app_c.state::<AppState>();
                            let cfg = state.config.read().unwrap().clone();
                            let db = state.db.clone();
                            let summary = tokio::task::spawn_blocking(move || {
                                let plans = plan_folders(&cfg, None);
                                execute_plans(&plans, &cfg, &db, "tray_manual")
                            })
                            .await;
                            if let Ok(sum) = summary {
                                let _ = app_c.emit("fsp://sort-event", &sum);
                            }
                        });
                    }
                    "start" => {
                        let state = app.state::<AppState>();
                        let cfg = state.config.read().unwrap().clone();
                        let _ = state.watcher.start(app, &cfg, state.db.clone());
                    }
                    "pause_15" => {
                        let state = app.state::<AppState>();
                        state.watcher.pause(app, Some(15));
                    }
                    "stop" => {
                        let state = app.state::<AppState>();
                        state.watcher.stop(app);
                    }
                    "quit" => {
                        let state = app.state::<AppState>();
                        state.watcher.stop(app);
                        app.exit(0);
                    }
                    _ => {}
                });

            let tray_icon_builder = if let Some(icon) = app.default_window_icon() {
                tray_icon_builder.icon(icon.clone())
            } else {
                tray_icon_builder
            };
            tray_icon_builder.build(app)?;

            // Apply saved Dark/Light/System theme and Windows 11 Mica backdrop
            apply_native_appearance(
                &handle,
                &initial_config.theme,
                initial_config.vibrancy_enabled,
            );

            // Respect start minimized flag or setting
            if start_minimized_arg || initial_config.start_minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }

            // Auto-start watching if configured
            if initial_config.auto_start_watching {
                let _ = watcher_mgr.start(&handle, &initial_config, db.clone());
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let minimize = window
                    .state::<AppState>()
                    .config
                    .read()
                    .map(|c| c.minimize_to_tray_on_close)
                    .unwrap_or(true);
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_config,
            commands::was_migrated_from_legacy,
            commands::save_config,
            commands::import_legacy_config_cmd,
            commands::get_presets,
            commands::apply_preset,
            commands::export_rules_json,
            commands::import_rules_json,
            commands::get_rule_conflicts,
            commands::get_watcher_status,
            commands::start_watcher,
            commands::stop_watcher,
            commands::pause_watcher,
            commands::resume_watcher,
            commands::preview_sort,
            commands::execute_sort,
            commands::sort_now,
            commands::test_file,
            commands::get_dashboard_stats,
            commands::query_history,
            commands::query_batches,
            commands::undo_operation,
            commands::undo_batch_cmd,
            commands::clear_history,
            commands::reveal_in_explorer,
            commands::open_app_data_dir,
            commands::apply_window_appearance,
        ])
        .run(tauri::generate_context!())
        .expect("error while running File Sorter Pro");
}
