export type MatchMode = "all" | "any" | "none";
export type CompareOp = "gt" | "gte" | "lt" | "lte";

export type Condition =
  | { type: "extension"; values: string[] }
  | { type: "filename_contains"; value: string; case_sensitive: boolean }
  | { type: "filename_glob"; pattern: string }
  | { type: "filename_regex"; pattern: string }
  | { type: "file_size"; operator: CompareOp; bytes: number }
  | { type: "file_age_days"; operator: CompareOp; days: number }
  | { type: "mime_type"; prefixes: string[] };

export type RuleAction =
  | {
      type: "move";
      destination_template: string;
      rename_template?: string | null;
    }
  | {
      type: "copy";
      destination_template: string;
      rename_template?: string | null;
    }
  | {
      type: "extract_zip";
      destination_template: string;
      create_subfolder: boolean;
      trash_archive: boolean;
    }
  | { type: "trash" }
  | { type: "ignore" };

export type ConflictPolicy =
  | "rename"
  | "skip_duplicate_else_rename"
  | "trash_duplicate_else_rename"
  | "keep_newest"
  | "overwrite"
  | "skip";

export interface Rule {
  id: string;
  name: string;
  color: string;
  enabled: boolean;
  match_mode: MatchMode;
  conditions: Condition[];
  action: RuleAction;
  conflict_policy?: ConflictPolicy | null;
  stop_processing: boolean;
}

export interface WatchedFolder {
  id: string;
  name: string;
  path: string;
  enabled: boolean;
  recursive: boolean;
  sort_existing_on_start: boolean;
  rule_ids?: string[] | null;
  ignore_patterns: string[];
}

export interface AppConfig {
  version: number;
  destination_base: string;
  watched_folders: WatchedFolder[];
  rules: Rule[];
  global_ignore_patterns: string[];
  default_conflict_policy: ConflictPolicy;
  stability_delay_ms: number;
  auto_start_watching: boolean;
  start_on_boot: boolean;
  start_minimized: boolean;
  minimize_to_tray_on_close: boolean;
  notifications_enabled: boolean;
  theme: "dark" | "light" | "system";
  vibrancy_enabled: boolean;
}

export interface FileSnapshot {
  path: string;
  file_name: string;
  stem: string;
  extension: string;
  size_bytes: number;
  modified_ts: number;
  detected_mime?: string | null;
  source_folder_name: string;
}

export interface ConditionResult {
  description: string;
  matched: boolean;
}

export interface RuleTrace {
  rule_id: string;
  rule_name: string;
  rule_color: string;
  enabled: boolean;
  matched: boolean;
  conditions: ConditionResult[];
}

export interface RuleConflict {
  rule_a_id: string;
  rule_a_name: string;
  rule_b_id: string;
  rule_b_name: string;
  overlapping_extensions: string[];
}

export interface PlannedAction {
  id: string;
  source_path: string;
  file_name: string;
  file_size: number;
  watched_folder_id: string;
  watched_folder_name: string;
  rule_id: string;
  rule_name: string;
  rule_color: string;
  action_kind: string;
  destination_path?: string | null;
  conflict_note?: string | null;
  is_exact_duplicate: boolean;
  will_skip: boolean;
  detected_mime?: string | null;
}

export interface RuleTestResult {
  file: FileSnapshot;
  ignored_by_pattern?: string | null;
  matched_plan?: PlannedAction | null;
  traces: RuleTrace[];
}

export interface HistoryOperation {
  id: string;
  batch_id: string;
  timestamp: string;
  rule_id: string;
  rule_name: string;
  rule_color: string;
  action: string;
  source_path: string;
  destination_path?: string | null;
  file_name: string;
  file_size: number;
  status: string;
  message?: string | null;
  undone: boolean;
}

export interface HistoryBatch {
  id: string;
  created_at: string;
  trigger: string;
  total_files: number;
  total_bytes: number;
  undone: boolean;
}

export interface CategoryStat {
  rule_name: string;
  rule_color: string;
  file_count: number;
  total_bytes: number;
}

export interface DailyStat {
  date: string;
  file_count: number;
  total_bytes: number;
}

export interface DashboardStats {
  total_sorted: number;
  sorted_today: number;
  sorted_last_7_days: number;
  total_bytes_organized: number;
  duplicates_handled: number;
  active_rules: number;
  active_folders: number;
  categories: CategoryStat[];
  daily_activity: DailyStat[];
  recent_operations: HistoryOperation[];
}

export interface WatcherStatus {
  running: boolean;
  paused_until?: string | null;
  watched_count: number;
  active_paths: string[];
  errors: string[];
}

export interface ExecutionSummary {
  batch_id: string;
  succeeded: number;
  skipped: number;
  failed: number;
  total_bytes: number;
  operations: HistoryOperation[];
}

export interface UndoSummary {
  restored: number;
  failed: number;
  messages: string[];
}

export interface RulePreset {
  id: string;
  name: string;
  description: string;
  rules: Rule[];
}

export type NavTab =
  | "dashboard"
  | "folders"
  | "rules"
  | "dry-run"
  | "history"
  | "settings";

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: "success" | "info" | "warning" | "error";
}
