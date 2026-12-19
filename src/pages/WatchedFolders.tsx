import { FolderOpen } from "lucide-react";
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
        <h1 className="text-xl font-semibold">Watched folders</h1>
        <button onClick={addFolder} className="btn btn-primary">Add folder</button>
      </div>

      {config.watched_folders.length === 0 ? (
        <p className="border-t border-zinc-800 py-5 text-xs text-zinc-400">
          Add a folder to watch for new files.
        </p>
      ) : (
        <div className="divide-y divide-zinc-800 border-y border-zinc-800">
          {config.watched_folders.map((folder) => (
            <section key={folder.id} className="py-5 space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  aria-label={`Enable ${folder.name}`}
                  checked={folder.enabled}
                  onChange={(e) => updateFolder(folder.id, { enabled: e.target.checked })}
                  className="size-4 accent-sky-500"
                />
                <input
                  value={folder.name}
                  aria-label="Folder name"
                  onChange={(e) => updateFolder(folder.id, { name: e.target.value })}
                  className="min-w-0 flex-1 text-sm font-semibold px-1 py-1 rounded hover:bg-zinc-900 focus:bg-zinc-900"
                />
                <button className="btn" onClick={() => onPreviewFolder(folder.id)}>Preview</button>
                <button className="btn" onClick={() => onSortFolder(folder.id)}>Sort now</button>
                <button className="px-2 py-1.5 cursor-pointer text-zinc-400 hover:text-rose-300"
                  title="Stop watching this folder" onClick={() => removeFolder(folder.id)}>
                  Remove
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  aria-label="Folder path"
                  value={folder.path}
                  onChange={(e) => updateFolder(folder.id, { path: e.target.value })}
                  className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-md px-3 py-1.5"
                />
                <button className="btn" onClick={() => browseFolderPath(folder)}>Browse</button>
                <button className="btn" onClick={() => api.revealInExplorer(folder.path)} title="Open in Explorer">
                  <FolderOpen className="size-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-zinc-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" className="accent-sky-500" checked={folder.recursive}
                    onChange={(e) => updateFolder(folder.id, { recursive: e.target.checked })} />
                  Include subfolders
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" className="accent-sky-500" checked={folder.sort_existing_on_start}
                    onChange={(e) => updateFolder(folder.id, { sort_existing_on_start: e.target.checked })} />
                  Sort existing files on start
                </label>
              </div>
              <details>
                <summary className="text-zinc-400 hover:text-zinc-100">
                  {folder.rule_ids ? `${folder.rule_ids.length} rule${folder.rule_ids.length === 1 ? "" : "s"} selected` : "All enabled rules"}
                  {folder.ignore_patterns.length ? `, ${folder.ignore_patterns.length} ignore pattern${folder.ignore_patterns.length === 1 ? "" : "s"}` : ", no folder exclusions"}
                </summary>
                <div className="mt-4 space-y-3">
                  <div className="flex items-center gap-5">
                    <h2 className="font-semibold">Rules for this folder</h2>
                    {folder.rule_ids && (
                      <button className="text-sky-400 cursor-pointer" onClick={() => updateFolder(folder.id, { rule_ids: null })}>
                        Use all rules
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {config.rules.map((rule) => (
                      <label key={rule.id} className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" className="accent-sky-500"
                          checked={folder.rule_ids?.includes(rule.id) ?? true}
                          onChange={() => toggleRuleScope(folder, rule.id)} />
                        <span className="truncate" title={rule.name}>{rule.name}</span>
                        {!rule.enabled && <span className="text-zinc-400">(disabled)</span>}
                      </label>
                    ))}
                  </div>
                  <label className="block text-zinc-300">
                    Ignore files matching these patterns, separated by commas
                    <input
                      defaultValue={folder.ignore_patterns.join(", ")}
                      placeholder="*.iso, keep_*"
                      onBlur={(e) => {
                        const patterns = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
                        if (patterns.join(",") !== folder.ignore_patterns.join(",")) {
                          updateFolder(folder.id, { ignore_patterns: patterns });
                        }
                      }}
                      className="block w-full mt-1.5 bg-zinc-900 border border-zinc-800 rounded-md px-3 py-1.5"
                    />
                  </label>
                </div>
              </details>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
