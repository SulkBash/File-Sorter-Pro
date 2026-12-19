use crate::models::{
    AppConfig, CompareOp, Condition, ConflictPolicy, MatchMode, Rule, RuleAction, RulePreset,
    WatchedFolder,
};
use crate::rules::normalize_ext;
use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub fn app_data_dir() -> PathBuf {
    let base = dirs::config_dir()
        .or_else(dirs::data_local_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("FileSorterPro");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn config_file_path() -> PathBuf {
    app_data_dir().join("config.json")
}

pub fn db_file_path() -> PathBuf {
    app_data_dir().join("history.db")
}

pub fn default_ignore_patterns() -> Vec<String> {
    vec![
        "*.crdownload".into(),
        "*.part".into(),
        "*.tmp".into(),
        "*.temp".into(),
        "*.opdownload".into(),
        "*.download".into(),
        "*.partial".into(),
        "desktop.ini".into(),
        "Thumbs.db".into(),
        ".DS_Store".into(),
        "~$*".into(),
    ]
}

fn make_ext_rule(name: &str, color: &str, exts: &[&str], dest_tpl: &str) -> Rule {
    let mut seen = Vec::new();
    for e in exts {
        let norm = normalize_ext(e);
        if !norm.is_empty() && !seen.contains(&norm) {
            seen.push(norm);
        }
    }
    Rule {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        color: color.to_string(),
        enabled: true,
        match_mode: MatchMode::All,
        conditions: vec![Condition::Extension { values: seen }],
        action: RuleAction::Move {
            destination_template: dest_tpl.to_string(),
            rename_template: None,
        },
        conflict_policy: None,
        stop_processing: true,
    }
}

pub fn default_config() -> AppConfig {
    let home = dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("C:\\Users\\Public"))
        .to_string_lossy()
        .to_string();
    let downloads = dirs::download_dir()
        .unwrap_or_else(|| Path::new(&home).join("Downloads"))
        .to_string_lossy()
        .to_string();

    AppConfig {
        version: 2,
        destination_base: home,
        watched_folders: vec![WatchedFolder {
            id: Uuid::new_v4().to_string(),
            name: "Downloads".into(),
            path: downloads,
            enabled: true,
            recursive: false,
            sort_existing_on_start: true,
            rule_ids: None,
            ignore_patterns: vec![],
        }],
        rules: vec![
            make_ext_rule(
                "Books",
                "#f59e0b",
                &[
                    ".pdf", ".epub", ".mobi", ".azw", ".azw3", ".djvu", ".fb2", ".ibooks", ".lit",
                    ".prc", ".pdb", ".oxps", ".xps",
                ],
                "{dest}/{category}",
            ),
            make_ext_rule(
                "Images",
                "#ec4899",
                &[
                    ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tiff", ".tif", ".ico", ".webp",
                    ".svg", ".psd", ".ai", ".raw", ".heic", ".heif", ".avif",
                ],
                "{dest}/{category}",
            ),
            make_ext_rule(
                "Videos",
                "#8b5cf6",
                &[
                    ".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".mpeg", ".mpg", ".m4v",
                    ".3gp", ".webm", ".vob", ".ogv", ".m2ts", ".ts", ".mts",
                ],
                "{dest}/{category}",
            ),
            make_ext_rule(
                "Documents",
                "#3b82f6",
                &[
                    ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".rtf", ".odt",
                    ".ods", ".odp", ".csv", ".tex", ".wpd", ".pages", ".numbers", ".key", ".md",
                ],
                "{dest}/{category}",
            ),
            make_ext_rule(
                "Music",
                "#10b981",
                &[
                    ".mp3", ".wav", ".flac", ".aac", ".ogg", ".wma", ".m4a", ".ape", ".alac",
                    ".mid", ".midi", ".opus",
                ],
                "{dest}/{category}",
            ),
            make_ext_rule(
                "Programs",
                "#6366f1",
                &[
                    ".exe", ".msi", ".dmg", ".pkg", ".deb", ".rpm", ".apk", ".jar", ".zip", ".rar",
                    ".tar", ".gz", ".7z", ".bz2", ".xz", ".iso", ".img",
                ],
                "{dest}/{category}",
            ),
            make_ext_rule("Torrents", "#14b8a6", &[".torrent"], "{dest}/{category}"),
        ],
        global_ignore_patterns: default_ignore_patterns(),
        default_conflict_policy: ConflictPolicy::SkipDuplicateElseRename,
        stability_delay_ms: 800,
        auto_start_watching: false,
        start_on_boot: false,
        start_minimized: false,
        minimize_to_tray_on_close: true,
        notifications_enabled: true,
        theme: "dark".into(),
        vibrancy_enabled: true,
    }
}

#[derive(Debug, Deserialize)]
struct LegacyCategory {
    extensions: Vec<String>,
    #[serde(default)]
    use_custom_path: bool,
    #[serde(default)]
    custom_path: String,
}

#[derive(Debug, Deserialize)]
struct LegacyConfig {
    downloads_folder: Option<String>,
    destination_base: Option<String>,
    categories: Option<HashMap<String, LegacyCategory>>,
    auto_start: Option<bool>,
    start_on_startup: Option<bool>,
    sort_existing_files: Option<bool>,
}

const PALETTE: &[&str] = &[
    "#38bdf8", "#a855f7", "#f59e0b", "#ec4899", "#10b981", "#6366f1", "#14b8a6", "#f43f5e",
    "#84cc16",
];

fn normalize_path_separators(p: &str) -> String {
    #[cfg(windows)]
    {
        p.replace('/', "\\")
    }
    #[cfg(not(windows))]
    {
        p.to_string()
    }
}

/// Parse a legacy v1 Python `config.json` and convert it into a clean v2 `AppConfig`.
pub fn migrate_legacy_config(path: &Path) -> Result<AppConfig, String> {
    let raw = std::fs::read_to_string(path)
        .map_err(|e| format!("Could not read legacy config '{}': {}", path.display(), e))?;
    let legacy: LegacyConfig = serde_json::from_str(&raw)
        .map_err(|e| format!("Invalid legacy config JSON: {}", e))?;

    let mut cfg = default_config();

    if let Some(dest) = legacy.destination_base.filter(|s| !s.trim().is_empty()) {
        cfg.destination_base = normalize_path_separators(dest.trim());
    }
    if let Some(dl) = legacy.downloads_folder.filter(|s| !s.trim().is_empty()) {
        if let Some(first) = cfg.watched_folders.first_mut() {
            first.path = normalize_path_separators(dl.trim());
            first.sort_existing_on_start = legacy.sort_existing_files.unwrap_or(true);
        }
    }
    if let Some(auto) = legacy.auto_start {
        cfg.auto_start_watching = auto;
    }
    if let Some(boot) = legacy.start_on_startup {
        cfg.start_on_boot = boot;
    }

    if let Some(cats) = legacy.categories {
        let mut names: Vec<String> = cats.keys().cloned().collect();
        names.sort();
        let mut migrated_rules = Vec::new();
        for (idx, name) in names.into_iter().enumerate() {
            if let Some(cat) = cats.get(&name) {
                let mut exts = Vec::new();
                for e in &cat.extensions {
                    let norm = normalize_ext(e);
                    if !norm.is_empty() && !exts.contains(&norm) {
                        exts.push(norm);
                    }
                }
                let dest_tpl = if cat.use_custom_path && !cat.custom_path.trim().is_empty() {
                    normalize_path_separators(cat.custom_path.trim())
                } else {
                    "{dest}/{category}".to_string()
                };
                let color = match name.as_str() {
                    "Books" => "#f59e0b",
                    "Images" => "#ec4899",
                    "Videos" => "#8b5cf6",
                    "Documents" => "#3b82f6",
                    "Music" => "#10b981",
                    "Programs" => "#6366f1",
                    "Torrents" => "#14b8a6",
                    "Modeling" => "#06b6d4",
                    _ => PALETTE[idx % PALETTE.len()],
                };
                migrated_rules.push(Rule {
                    id: Uuid::new_v4().to_string(),
                    name,
                    color: color.to_string(),
                    enabled: true,
                    match_mode: MatchMode::All,
                    conditions: vec![Condition::Extension { values: exts }],
                    action: RuleAction::Move {
                        destination_template: dest_tpl,
                        rename_template: None,
                    },
                    conflict_policy: None,
                    stop_processing: true,
                });
            }
        }
        if !migrated_rules.is_empty() {
            cfg.rules = migrated_rules;
        }
    }

    Ok(cfg)
}

/// Find a legacy v1 config near the executable or workspace if present.
pub fn discover_legacy_config_path() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("legacy").join("config.json"));
        candidates.push(cwd.join("config.json"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join("legacy").join("config.json"));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("legacy").join("config.json"));
            candidates.push(dir.join("config.json"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Load config from `%APPDATA%/FileSorterPro/config.json`.
/// On first run, automatically migrates legacy v1 `config.json` if discovered.
pub fn load_or_init_config() -> (AppConfig, bool) {
    let path = config_file_path();
    if path.exists() {
        match std::fs::read_to_string(&path) {
            Ok(raw) => match serde_json::from_str::<AppConfig>(&raw) {
                Ok(cfg) => return (cfg, false),
                Err(e) => {
                    tracing::error!("Corrupted config.json, backing up before reset: {}", e);
                    let backup = path.with_extension("json.corrupt.bak");
                    let _ = std::fs::copy(&path, backup);
                }
            },
            Err(e) => {
                tracing::error!("Failed reading config.json: {}", e);
            }
        }
    }

    if let Some(legacy_path) = discover_legacy_config_path() {
        if let Ok(migrated) = migrate_legacy_config(&legacy_path) {
            let _ = save_config_atomic(&migrated);
            return (migrated, true);
        }
    }

    let cfg = default_config();
    let _ = save_config_atomic(&cfg);
    (cfg, false)
}

/// Atomically persist configuration (write `.tmp` then rename) so crashes never truncate config.
pub fn save_config_atomic(config: &AppConfig) -> Result<(), String> {
    let path = config_file_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Failed creating config dir: {}", e))?;
    }
    let tmp_path = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Failed serializing config: {}", e))?;
    std::fs::write(&tmp_path, json).map_err(|e| format!("Failed writing temp config: {}", e))?;
    std::fs::rename(&tmp_path, &path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp_path);
        format!("Failed replacing config file: {}", e)
    })
}

/// Built-in starter rule packs users can merge with one click.
pub fn builtin_presets() -> Vec<RulePreset> {
    vec![
        RulePreset {
            id: "3d-printing".into(),
            name: "3D Printing & CAD".into(),
            description: "Organize STL, 3MF, STEP, OBJ, and G-code files cleanly by file type.".into(),
            rules: vec![
                make_ext_rule(
                    "3D Models",
                    "#06b6d4",
                    &[".stl", ".3mf", ".obj", ".stp", ".step", ".iges", ".igs", ".f3d", ".blend"],
                    "{dest}/Modeling/{ext_upper}",
                ),
                make_ext_rule(
                    "G-Code Slices",
                    "#0ea5e9",
                    &[".gcode", ".bgcode"],
                    "{dest}/Modeling/GCode/{year}-{month}",
                ),
            ],
        },
        RulePreset {
            id: "photography".into(),
            name: "Date-Organized Photos & Screenshots".into(),
            description: "Separate Screenshots automatically and file photos into Year/Month folders.".into(),
            rules: vec![
                Rule {
                    id: Uuid::new_v4().to_string(),
                    name: "Screenshots".into(),
                    color: "#f43f5e".into(),
                    enabled: true,
                    match_mode: MatchMode::All,
                    conditions: vec![
                        Condition::Extension {
                            values: vec![".png".into(), ".jpg".into(), ".jpeg".into(), ".webp".into()],
                        },
                        Condition::FilenameGlob {
                            pattern: "*screenshot*".into(),
                        },
                    ],
                    action: RuleAction::Move {
                        destination_template: "{dest}/Images/Screenshots/{year}-{month}".into(),
                        rename_template: None,
                    },
                    conflict_policy: None,
                    stop_processing: true,
                },
                Rule {
                    id: Uuid::new_v4().to_string(),
                    name: "Photos by Date".into(),
                    color: "#ec4899".into(),
                    enabled: true,
                    match_mode: MatchMode::All,
                    conditions: vec![Condition::MimeType {
                        prefixes: vec!["image/".into()],
                    }],
                    action: RuleAction::Move {
                        destination_template: "{dest}/Images/{year}/{month}".into(),
                        rename_template: None,
                    },
                    conflict_policy: None,
                    stop_processing: true,
                },
            ],
        },
        RulePreset {
            id: "developer".into(),
            name: "Developer & Archives".into(),
            description: "Route code/configs, auto-extract ZIP archives, and clean up old installers.".into(),
            rules: vec![
                make_ext_rule(
                    "Code & Configs",
                    "#22c55e",
                    &[".json", ".yaml", ".yml", ".toml", ".xml", ".sql", ".py", ".rs", ".ts", ".js", ".sh", ".ps1"],
                    "{dest}/DevFiles/{ext_upper}",
                ),
                Rule {
                    id: Uuid::new_v4().to_string(),
                    name: "Old Installers Cleanup".into(),
                    color: "#ef4444".into(),
                    enabled: true,
                    match_mode: MatchMode::All,
                    conditions: vec![
                        Condition::Extension {
                            values: vec![".exe".into(), ".msi".into()],
                        },
                        Condition::FileAgeDays {
                            operator: CompareOp::Gte,
                            days: 30,
                        },
                    ],
                    action: RuleAction::Trash,
                    conflict_policy: None,
                    stop_processing: true,
                },
            ],
        },
        RulePreset {
            id: "invoices-receipts".into(),
            name: "Invoices & Financial PDFs".into(),
            description: "Catch invoices, receipts, and statements by filename + PDF magic bytes.".into(),
            rules: vec![Rule {
                id: Uuid::new_v4().to_string(),
                name: "Invoices & Receipts".into(),
                color: "#eab308".into(),
                enabled: true,
                match_mode: MatchMode::All,
                conditions: vec![
                    Condition::MimeType {
                        prefixes: vec!["application/pdf".into()],
                    },
                    Condition::FilenameRegex {
                        pattern: "(?i)(invoice|receipt|statement|tax|bill)".into(),
                    },
                ],
                action: RuleAction::Move {
                    destination_template: "{dest}/Finance/{year}/{month}".into(),
                    rename_template: Some("{date}_{clean_stem}".into()),
                },
                conflict_policy: None,
                stop_processing: true,
            }],
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_legacy_python_config_including_custom_paths_and_dedupes_dmg() {
        let dir = tempfile::tempdir().unwrap();
        let legacy_path = dir.path().join("config.json");
        std::fs::write(
            &legacy_path,
            r#"{
                "downloads_folder": "C:\\Users\\kevin/Downloads",
                "destination_base": "C:\\Users\\kevin",
                "categories": {
                    "Programs": {
                        "extensions": [".exe", ".dmg", ".dmg"],
                        "use_custom_path": false,
                        "custom_path": ""
                    },
                    "Modeling": {
                        "extensions": [".stp", ".stl", ".3mf"],
                        "use_custom_path": true,
                        "custom_path": "C:/Users/kevin/Modeling"
                    }
                },
                "start_on_startup": true,
                "auto_start": false,
                "sort_existing_files": true
            }"#,
        )
        .unwrap();

        let migrated = migrate_legacy_config(&legacy_path).unwrap();
        assert_eq!(migrated.version, 2);
        assert!(migrated.start_on_boot);
        assert_eq!(migrated.watched_folders[0].path, "C:\\Users\\kevin\\Downloads");

        let modeling = migrated.rules.iter().find(|r| r.name == "Modeling").unwrap();
        match &modeling.action {
            RuleAction::Move { destination_template, .. } => {
                assert_eq!(destination_template, "C:\\Users\\kevin\\Modeling");
            }
            _ => panic!("expected Move action"),
        }

        let programs = migrated.rules.iter().find(|r| r.name == "Programs").unwrap();
        match &programs.conditions[0] {
            Condition::Extension { values } => {
                assert_eq!(values, &vec![".exe".to_string(), ".dmg".to_string()]);
            }
            _ => panic!("expected Extension condition"),
        }
    }
}
