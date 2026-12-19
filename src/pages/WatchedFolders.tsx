import {
  FolderOpen,
  FolderPlus,
  ScanSearch,
  Trash2,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import type { AppConfig, WatchedFolder } from "../types";

interface WatchedFoldersProps {
  config: AppConfig;
  onSaveConfig: (cfg: AppConfig) => Promise<void>;
  onPreviewFolder: (folderId: string) => void;
  onSortFolder: (folderId: string) => void;
}

export function WatchedFolders({
  config,
  onSaveConfig,
  onPreviewFolder,
  onSortFolder,
}: WatchedFoldersProps) {
  const addFolder = async () => {
    const picked = await api.pickFolder("Choose a folder to watch");
    if (!picked) return;
    const parts = picked.split(/[\\/]/).filter(Boolean);
    const name = parts[parts.length - 1] || "Watched Folder";
    const newFolder: WatchedFolder = {
      id: crypto.randomUUID(),
      name,
      path: picked,
      enabled: true,
      recursive: false,
      sort_existing_on_start: false,
      rule_ids: null,
      ignore_patterns: [],
    };
    await onSaveConfig({
      ...config,
      watched_folders: [...config.watched_folders, newFolder],
    });
  };

  const updateFolder = async (id: string, patch: Partial<WatchedFolder>) => {
    const updated = config.watched_folders.map((f) =>
      f.id === id ? { ...f, ...patch } : f
    );
    await onSaveConfig({ ...config, watched_folders: updated });
  };

  const browseFolderPath = async (folder: WatchedFolder) => {
    const picked = await api.pickFolder(`Select path for ${folder.name}`);
    if (picked) {
      await updateFolder(folder.id, { path: picked });
    }
  };

  const removeFolder = async (id: string) => {
    await onSaveConfig({
      ...config,
      watched_folders: config.watched_folders.filter((f) => f.id !== id),
    });
  };

  const toggleRuleScope = async (folder: WatchedFolder, ruleId: string) => {
    const current = folder.rule_ids ?? config.rules.map((r) => r.id);
    const exists = current.includes(ruleId);
    const next = exists ? current.filter((x) => x !== ruleId) : [...current, ruleId];
    await updateFolder(folder.id, {
      rule_ids: next.length === config.rules.length ? null : next,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
            Watched Folders
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Folders monitored for incoming files.
          </p>
        </div>
        <button
          onClick={addFolder}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold text-xs transition cursor-pointer"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          Add Folder
        </button>
      </div>

      {config.watched_folders.length === 0 ? (
        <div className="p-10 rounded-lg border border-dashed border-zinc-800 text-center space-y-3">
          <p className="text-xs text-zinc-400">No watched folders configured.</p>
          <button
            onClick={addFolder}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold text-xs cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Add Folder
          </button>
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/80 border-y border-zinc-800/80">
          {config.watched_folders.map((folder) => (
            <div
              key={folder.id}
              className={`py-5 transition ${folder.enabled ? "" : "opacity-60"}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex-1 min-w-[260px] space-y-2">
                  <div className="flex items-center gap-3">
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={folder.enabled}
                        onChange={(e) =>
                          updateFolder(folder.id, { enabled: e.target.checked })
                        }
                        className="sr-only peer"
                      />
                      <div className="w-8 h-4.5 bg-zinc-700 peer-checked:bg-sky-500 rounded-full after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:after:translate-x-3.5" />
                    </label>
                    <input
                      value={folder.name}
                      onChange={(e) =>
                        updateFolder(folder.id, { name: e.target.value })
                      }
                      className="bg-transparent text-sm font-semibold text-zinc-100 focus:outline-none focus:bg-zinc-900 px-2 py-0.5 -ml-2 rounded"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      value={folder.path}
                      onChange={(e) =>
                        updateFolder(folder.id, { path: e.target.value })
                      }
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-300 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      onClick={() => browseFolderPath(folder)}
                      className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition cursor-pointer"
                    >
                      Browse
                    </button>
                    <button
                      onClick={() => api.revealInExplorer(folder.path)}
                      title="Open in Explorer"
                      className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onPreviewFolder(folder.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition cursor-pointer"
                  >
                    <ScanSearch className="w-3.5 h-3.5 text-zinc-400" />
                    Preview
                  </button>
                  <button
                    onClick={() => onSortFolder(folder.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-xs font-semibold text-sky-300 transition cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Sort Now
                  </button>
                  <button
                    onClick={() => removeFolder(folder.id)}
                    title="Remove watched folder"
                    className="p-1.5 rounded-lg hover:bg-rose-500/15 text-zinc-500 hover:text-rose-300 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-wrap items-center gap-5">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={folder.recursive}
                      onChange={(e) =>
                        updateFolder(folder.id, { recursive: e.target.checked })
                      }
                      className="accent-sky-500 rounded"
                    />
                    Include subfolders
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={folder.sort_existing_on_start}
                      onChange={(e) =>
                        updateFolder(folder.id, {
                          sort_existing_on_start: e.target.checked,
                        })
                      }
                      className="accent-sky-500 rounded"
                    />
                    Sort existing files on start
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">
                    Folder ignore globs (comma separated)
                  </label>
                  <input
                    value={folder.ignore_patterns.join(", ")}
                    placeholder="e.g. *.iso, keep_*"
                    onChange={(e) =>
                      updateFolder(folder.id, {
                        ignore_patterns: e.target.value
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-300 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div className="mt-3.5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] text-zinc-500">
                    Active rules ({folder.rule_ids ? `${folder.rule_ids.length} selected` : "All enabled rules"})
                  </span>
                  {folder.rule_ids && (
                    <button
                      onClick={() => updateFolder(folder.id, { rule_ids: null })}
                      className="text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      Use all rules
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {config.rules.map((r) => {
                    const active =
                      folder.rule_ids === null ||
                      folder.rule_ids === undefined ||
                      folder.rule_ids.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        onClick={() => toggleRuleScope(folder, r.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition cursor-pointer ${
                          active
                            ? "bg-zinc-900 border-zinc-700 text-zinc-200"
                            : "bg-transparent border-zinc-800/70 text-zinc-500"
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{
                            backgroundColor: active ? r.color : "#3f3f46",
                          }}
                        />
                        {r.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
