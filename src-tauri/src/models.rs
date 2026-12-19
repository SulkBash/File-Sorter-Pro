use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MatchMode {
    All,
    Any,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CompareOp {
    Gt,
    Gte,
    Lt,
    Lte,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Condition {
    Extension {
        values: Vec<String>,
    },
    FilenameContains {
        value: String,
        #[serde(default)]
        case_sensitive: bool,
    },
    FilenameGlob {
        pattern: String,
    },
    FilenameRegex {
        pattern: String,
    },
    FileSize {
        operator: CompareOp,
        bytes: u64,
    },
    FileAgeDays {
        operator: CompareOp,
        days: u64,
    },
    MimeType {
        prefixes: Vec<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RuleAction {
    Move {
        destination_template: String,
        #[serde(default)]
        rename_template: Option<String>,
    },
    Copy {
        destination_template: String,
        #[serde(default)]
        rename_template: Option<String>,
    },
    ExtractZip {
        destination_template: String,
        #[serde(default = "default_true")]
        create_subfolder: bool,
        #[serde(default)]
        trash_archive: bool,
    },
    Trash,
    Ignore,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ConflictPolicy {
    Rename,
    SkipDuplicateElseRename,
    TrashDuplicateElseRename,
    KeepNewest,
    Overwrite,
    Skip,
}

fn default_true() -> bool {
    true
}

fn default_stability_ms() -> u64 {
    800
}

fn default_theme() -> String {
    "dark".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub color: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_match_all")]
    pub match_mode: MatchMode,
    pub conditions: Vec<Condition>,
    pub action: RuleAction,
    #[serde(default)]
    pub conflict_policy: Option<ConflictPolicy>,
    #[serde(default = "default_true")]
    pub stop_processing: bool,
}

fn default_match_all() -> MatchMode {
    MatchMode::All
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatchedFolder {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub recursive: bool,
    #[serde(default = "default_true")]
    pub sort_existing_on_start: bool,
    #[serde(default)]
    pub rule_ids: Option<Vec<String>>,
    #[serde(default)]
    pub ignore_patterns: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub version: u32,
    pub destination_base: String,
    pub watched_folders: Vec<WatchedFolder>,
    pub rules: Vec<Rule>,
    pub global_ignore_patterns: Vec<String>,
    pub default_conflict_policy: ConflictPolicy,
    #[serde(default = "default_stability_ms")]
    pub stability_delay_ms: u64,
    #[serde(default = "default_true")]
    pub auto_start_watching: bool,
    #[serde(default)]
    pub start_on_boot: bool,
    #[serde(default)]
    pub start_minimized: bool,
    #[serde(default = "default_true")]
    pub minimize_to_tray_on_close: bool,
    #[serde(default = "default_true")]
    pub notifications_enabled: bool,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_true")]
    pub vibrancy_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileSnapshot {
    pub path: String,
    pub file_name: String,
    pub stem: String,
    pub extension: String,
    pub size_bytes: u64,
    pub modified_ts: i64,
    pub detected_mime: Option<String>,
    pub source_folder_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConditionResult {
    pub description: String,
    pub matched: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleTrace {
    pub rule_id: String,
    pub rule_name: String,
    pub rule_color: String,
    pub enabled: bool,
    pub matched: bool,
    pub conditions: Vec<ConditionResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleConflict {
    pub rule_a_id: String,
    pub rule_a_name: String,
    pub rule_b_id: String,
    pub rule_b_name: String,
    pub overlapping_extensions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlannedAction {
    pub id: String,
    pub source_path: String,
    pub file_name: String,
    pub file_size: u64,
    pub watched_folder_id: String,
    pub watched_folder_name: String,
    pub rule_id: String,
    pub rule_name: String,
    pub rule_color: String,
    pub action_kind: String,
    pub destination_path: Option<String>,
    pub conflict_note: Option<String>,
    pub is_exact_duplicate: bool,
    pub will_skip: bool,
    pub detected_mime: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleTestResult {
    pub file: FileSnapshot,
    pub ignored_by_pattern: Option<String>,
    pub matched_plan: Option<PlannedAction>,
    pub traces: Vec<RuleTrace>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryOperation {
    pub id: String,
    pub batch_id: String,
    pub timestamp: String,
    pub rule_id: String,
    pub rule_name: String,
    pub rule_color: String,
    pub action: String,
    pub source_path: String,
    pub destination_path: Option<String>,
    pub file_name: String,
    pub file_size: u64,
    pub status: String,
    pub message: Option<String>,
    pub undone: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryBatch {
    pub id: String,
    pub created_at: String,
    pub trigger: String,
    pub total_files: i64,
    pub total_bytes: i64,
    pub undone: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CategoryStat {
    pub rule_name: String,
    pub rule_color: String,
    pub file_count: i64,
    pub total_bytes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyStat {
    pub date: String,
    pub file_count: i64,
    pub total_bytes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardStats {
    pub total_sorted: i64,
    pub sorted_today: i64,
    pub sorted_last_7_days: i64,
    pub total_bytes_organized: i64,
    pub duplicates_handled: i64,
    pub active_rules: usize,
    pub active_folders: usize,
    pub categories: Vec<CategoryStat>,
    pub daily_activity: Vec<DailyStat>,
    pub recent_operations: Vec<HistoryOperation>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatcherStatus {
    pub running: bool,
    pub paused_until: Option<String>,
    pub watched_count: usize,
    pub active_paths: Vec<String>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExecutionSummary {
    pub batch_id: String,
    pub succeeded: usize,
    pub skipped: usize,
    pub failed: usize,
    pub total_bytes: u64,
    pub operations: Vec<HistoryOperation>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UndoSummary {
    pub restored: usize,
    pub failed: usize,
    pub messages: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RulePreset {
    pub id: String,
    pub name: String,
    pub description: String,
    pub rules: Vec<Rule>,
}
