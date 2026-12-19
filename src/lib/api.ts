import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppConfig,
  DashboardStats,
  ExecutionSummary,
  HistoryBatch,
  HistoryOperation,
  PlannedAction,
  RuleConflict,
  RulePreset,
  RuleTestResult,
  UndoSummary,
  WatcherStatus,
} from "../types";

export const api = {
  getConfig: () => invoke<AppConfig>("get_config"),
  wasMigratedFromLegacy: () => invoke<boolean>("was_migrated_from_legacy"),
  saveConfig: (newConfig: AppConfig) =>
    invoke<AppConfig>("save_config", { newConfig }),
  importLegacyConfig: (path?: string) =>
    invoke<AppConfig>("import_legacy_config_cmd", { path: path ?? null }),
  getPresets: () => invoke<RulePreset[]>("get_presets"),
  applyPreset: (presetId: string) =>
    invoke<AppConfig>("apply_preset", { presetId }),
  exportRulesJson: () => invoke<string>("export_rules_json"),
  importRulesJson: (json: string, replace: boolean) =>
    invoke<AppConfig>("import_rules_json", { json, replace }),
  getRuleConflicts: () => invoke<RuleConflict[]>("get_rule_conflicts"),

  getWatcherStatus: () => invoke<WatcherStatus>("get_watcher_status"),
  startWatcher: () => invoke<WatcherStatus>("start_watcher"),
  stopWatcher: () => invoke<WatcherStatus>("stop_watcher"),
  pauseWatcher: (minutes?: number) =>
    invoke<WatcherStatus>("pause_watcher", { minutes: minutes ?? null }),
  resumeWatcher: () => invoke<WatcherStatus>("resume_watcher"),

  previewSort: (folderId?: string) =>
    invoke<PlannedAction[]>("preview_sort", { folderId: folderId ?? null }),
  executeSort: (plans: PlannedAction[]) =>
    invoke<ExecutionSummary>("execute_sort", { plans }),
  sortNow: (folderId?: string) =>
    invoke<ExecutionSummary>("sort_now", { folderId: folderId ?? null }),
  testFile: (filePath: string) =>
    invoke<RuleTestResult>("test_file", { filePath }),

  getDashboardStats: () => invoke<DashboardStats>("get_dashboard_stats"),
  queryHistory: (params: {
    search?: string;
    ruleName?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }) =>
    invoke<HistoryOperation[]>("query_history", {
      search: params.search ?? null,
      ruleName: params.ruleName ?? null,
      status: params.status ?? null,
      limit: params.limit ?? 150,
      offset: params.offset ?? 0,
    }),
  queryBatches: (limit = 30) => invoke<HistoryBatch[]>("query_batches", { limit }),
  undoOperation: (opId: string) =>
    invoke<UndoSummary>("undo_operation", { opId }),
  undoBatch: (batchId: string) =>
    invoke<UndoSummary>("undo_batch_cmd", { batchId }),
  clearHistory: () => invoke<void>("clear_history"),

  revealInExplorer: (path: string) =>
    invoke<void>("reveal_in_explorer", { path }),
  openAppDataDir: () => invoke<string>("open_app_data_dir"),
  applyWindowAppearance: (theme: string, vibrancyEnabled: boolean) =>
    invoke<void>("apply_window_appearance", { theme, vibrancyEnabled }),

  pickFolder: async (title = "Select Folder"): Promise<string | null> => {
    const selected = await open({ directory: true, multiple: false, title });
    return typeof selected === "string" ? selected : null;
  },

  pickFile: async (title = "Select File"): Promise<string | null> => {
    const selected = await open({ directory: false, multiple: false, title });
    return typeof selected === "string" ? selected : null;
  },

  onSortEvent: (cb: (summary: ExecutionSummary) => void): Promise<UnlistenFn> =>
    listen<ExecutionSummary>("fsp://sort-event", (e) => cb(e.payload)),
  onWatcherStatus: (cb: (status: WatcherStatus) => void): Promise<UnlistenFn> =>
    listen<WatcherStatus>("fsp://watcher-status", (e) => cb(e.payload)),
  onConfigUpdated: (cb: (cfg: AppConfig) => void): Promise<UnlistenFn> =>
    listen<AppConfig>("fsp://config-updated", (e) => cb(e.payload)),
  onHistoryUpdated: (cb: () => void): Promise<UnlistenFn> =>
    listen("fsp://history-updated", () => cb()),
};
