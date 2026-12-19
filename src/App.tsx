import { useCallback, useEffect, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { ToastContainer } from "./components/ToastContainer";
import { api } from "./lib/api";
import { Dashboard } from "./pages/Dashboard";
import { DryRun } from "./pages/DryRun";
import { History } from "./pages/History";
import { Rules } from "./pages/Rules";
import { Settings } from "./pages/Settings";
import { WatchedFolders } from "./pages/WatchedFolders";
import type {
  AppConfig,
  DashboardStats,
  NavTab,
  RuleConflict,
  ToastMessage,
  WatcherStatus,
} from "./types";

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [conflicts, setConflicts] = useState<RuleConflict[]>([]);
  const [watcherStatus, setWatcherStatus] = useState<WatcherStatus>({
    running: false,
    paused_until: null,
    watched_count: 0,
    active_paths: [],
    errors: [],
  });
  const [migratedBanner, setMigratedBanner] = useState(false);
  const [sortingBusy, setSortingBusy] = useState(false);
  const [previewFolderId, setPreviewFolderId] = useState<string | null>(null);
  const [historyNonce, setHistoryNonce] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback(
    (
      title: string,
      description?: string,
      variant: ToastMessage["variant"] = "info"
    ) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-3), { id, title, description, variant }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshData = useCallback(async () => {
    const [cfg, st, ws, conf] = await Promise.all([
      api.getConfig(),
      api.getDashboardStats(),
      api.getWatcherStatus(),
      api.getRuleConflicts(),
    ]);
    setConfig(cfg);
    setStats(st);
    setWatcherStatus(ws);
    setConflicts(conf);
    setHistoryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    refreshData();
    api.wasMigratedFromLegacy().then((m) => {
      if (m) setMigratedBanner(true);
    });

    const unlisteners: Promise<() => void>[] = [
      api.onSortEvent((summary) => {
        refreshData();
        if (summary.succeeded > 0) {
          pushToast(
            `Organized ${summary.succeeded} file${summary.succeeded === 1 ? "" : "s"}`,
            summary.operations[0]?.file_name,
            "success"
          );
        }
      }),
      api.onWatcherStatus((status) => setWatcherStatus(status)),
      api.onConfigUpdated((cfg) => {
        setConfig(cfg);
        api.getRuleConflicts().then(setConflicts);
      }),
      api.onHistoryUpdated(() => {
        refreshData();
      }),
    ];

    return () => {
      unlisteners.forEach((p) => p.then((fn) => fn()));
    };
  }, [refreshData, pushToast]);

  // Apply Dark / Light / System theme + Windows 11 Mica class reactively
  useEffect(() => {
    if (!config) return;
    const rootEl = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const syncThemeClass = () => {
      const resolvedDark =
        config.theme === "dark" || (config.theme === "system" && media.matches);
      rootEl.classList.toggle("dark", resolvedDark);
      rootEl.classList.toggle("light", !resolvedDark);
      rootEl.classList.toggle("mica-active", config.vibrancy_enabled);
    };

    syncThemeClass();
    api.applyWindowAppearance(config.theme, config.vibrancy_enabled).catch(() => {});

    media.addEventListener("change", syncThemeClass);
    return () => media.removeEventListener("change", syncThemeClass);
  }, [config?.theme, config?.vibrancy_enabled]);

  const handleSaveConfig = async (next: AppConfig) => {
    const saved = await api.saveConfig(next);
    setConfig(saved);
    const [st, ws, conf] = await Promise.all([
      api.getDashboardStats(),
      api.getWatcherStatus(),
      api.getRuleConflicts(),
    ]);
    setStats(st);
    setWatcherStatus(ws);
    setConflicts(conf);
  };

  const handleStartWatcher = async () => {
    try {
      const ws = await api.startWatcher();
      setWatcherStatus(ws);
      pushToast(
        "Watcher started",
        `Watching ${ws.watched_count} folder${ws.watched_count === 1 ? "" : "s"}.`,
        "success"
      );
    } catch (e) {
      pushToast("Could not start watcher", String(e), "error");
    }
  };

  const handleStopWatcher = async () => {
    const ws = await api.stopWatcher();
    setWatcherStatus(ws);
    pushToast("Watcher stopped", undefined, "info");
  };

  const handlePauseWatcher = async (minutes?: number) => {
    const ws = await api.pauseWatcher(minutes);
    setWatcherStatus(ws);
    pushToast(
      "Watcher paused",
      ws.paused_until ? `Will auto-resume at ${ws.paused_until}` : undefined,
      "warning"
    );
  };

  const handleResumeWatcher = async () => {
    const ws = await api.resumeWatcher();
    setWatcherStatus(ws);
    pushToast("Watcher resumed", undefined, "success");
  };

  const handleSortNow = async (folderId?: string) => {
    if (sortingBusy) return;
    setSortingBusy(true);
    try {
      const summary = await api.sortNow(folderId);
      if (summary.succeeded === 0 && summary.skipped === 0 && summary.failed === 0) {
        pushToast("No files to sort", "No matching files found to organize.", "info");
      } else {
        pushToast(
          "Sort complete",
          `${summary.succeeded} organized · ${summary.skipped} skipped · ${summary.failed} failed`,
          summary.failed > 0 ? "warning" : "success"
        );
      }
      await refreshData();
    } catch (e) {
      pushToast("Sort failed", String(e), "error");
    } finally {
      setSortingBusy(false);
    }
  };

  const handleUndoOp = async (opId: string) => {
    try {
      const res = await api.undoOperation(opId);
      pushToast("Operation undone", res.messages[0], "success");
      await refreshData();
    } catch (e) {
      pushToast("Undo failed", String(e), "error");
    }
  };

  const handleUndoBatch = async (batchId: string) => {
    try {
      const res = await api.undoBatch(batchId);
      pushToast(
        `Restored ${res.restored} file${res.restored === 1 ? "" : "s"}`,
        res.failed > 0 ? `${res.failed} could not be restored` : undefined,
        res.failed > 0 ? "warning" : "success"
      );
      await refreshData();
    } catch (e) {
      pushToast("Batch undo failed", String(e), "error");
    }
  };

  if (!config) {
    return (
      <div className="h-screen w-screen bg-zinc-950 flex items-center justify-center text-sm text-zinc-400">
        Loading File Sorter Pro...
      </div>
    );
  }

  return (
    <div className="app-shell h-screen w-screen bg-zinc-950 text-zinc-100 flex overflow-hidden transition-colors duration-200">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab !== "dry-run") setPreviewFolderId(null);
          setActiveTab(tab);
        }}
        watcherStatus={watcherStatus}
        foldersCount={config.watched_folders.filter((f) => f.enabled).length}
        conflictsCount={conflicts.length}
        sortingBusy={sortingBusy}
        onStartWatcher={handleStartWatcher}
        onStopWatcher={handleStopWatcher}
        onPauseWatcher={handlePauseWatcher}
        onResumeWatcher={handleResumeWatcher}
        onSortNow={() => handleSortNow()}
      />

      <main key={activeTab} className="min-w-0 flex-1 overflow-y-auto bg-zinc-950 p-7">
        <div className="max-w-6xl mx-auto">
          {activeTab === "dashboard" && (
            <Dashboard
              config={config}
              stats={stats}
              watcherStatus={watcherStatus}
              migratedBanner={migratedBanner}
              onDismissMigrated={() => setMigratedBanner(false)}
              onNavigate={setActiveTab}
              onUndoOp={handleUndoOp}
            />
          )}

          {activeTab === "folders" && (
            <WatchedFolders
              config={config}
              onSaveConfig={handleSaveConfig}
              onPreviewFolder={(folderId) => {
                setPreviewFolderId(folderId);
                setActiveTab("dry-run");
              }}
              onSortFolder={(folderId) => handleSortNow(folderId)}
            />
          )}

          {activeTab === "rules" && (
            <Rules
              config={config}
              conflicts={conflicts}
              onSaveConfig={handleSaveConfig}
              onToast={pushToast}
            />
          )}

          {activeTab === "dry-run" && (
            <DryRun
              config={config}
              initialFolderId={previewFolderId}
              onApplied={refreshData}
              onToast={pushToast}
            />
          )}

          {activeTab === "history" && (
            <History
              config={config}
              refreshNonce={historyNonce}
              onUndoOp={handleUndoOp}
              onUndoBatch={handleUndoBatch}
              onCleared={() => {
                pushToast("History cleared", undefined, "info");
                refreshData();
              }}
            />
          )}

          {activeTab === "settings" && (
            <Settings
              config={config}
              onSaveConfig={handleSaveConfig}
              onToast={pushToast}
            />
          )}
        </div>
      </main>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
