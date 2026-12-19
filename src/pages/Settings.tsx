import { useState } from "react";
import {
  FolderOpen,
  History as HistoryIcon,
  Monitor,
  Moon,
  RotateCcw,
  Save,
  Sun,
} from "lucide-react";
import { api } from "../lib/api";
import { CONFLICT_POLICY_LABELS } from "../lib/format";
import type { AppConfig, ConflictPolicy } from "../types";

interface SettingsProps {
  config: AppConfig;
  onSaveConfig: (cfg: AppConfig) => Promise<void>;
  onToast: (
    title: string,
    description?: string,
    variant?: "success" | "info" | "warning" | "error"
  ) => void;
}

const DEFAULT_IGNORES = [
  "*.crdownload",
  "*.part",
  "*.tmp",
  "*.temp",
  "*.opdownload",
  "*.download",
  "*.partial",
  "desktop.ini",
  "Thumbs.db",
  ".DS_Store",
  "~$*",
];

export function Settings({ config, onSaveConfig, onToast }: SettingsProps) {
  const [draft, setDraft] = useState<AppConfig>(structuredClone(config));
  const [dirty, setDirty] = useState(false);

  const update = (patch: Partial<AppConfig>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      if (patch.theme !== undefined || patch.vibrancy_enabled !== undefined) {
        const rootEl = document.documentElement;
        const sysDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        const isDark = next.theme === "dark" || (next.theme === "system" && sysDark);
        rootEl.classList.toggle("dark", isDark);
        rootEl.classList.toggle("light", !isDark);
        rootEl.classList.toggle("mica-active", next.vibrancy_enabled);
        api.applyWindowAppearance(next.theme, next.vibrancy_enabled).catch(() => {});
      }
      return next;
    });
    setDirty(true);
  };

  const browseDestBase = async () => {
    const picked = await api.pickFolder("Select Base Destination Folder");
    if (picked) update({ destination_base: picked });
  };

  const save = async () => {
    await onSaveConfig(draft);
    setDirty(false);
    onToast("Settings saved", undefined, "success");
  };

  const importLegacy = async () => {
    try {
      const picked = await api.pickFile("Select older config.json");
      if (!picked) return;
      const migrated = await api.importLegacyConfig(picked);
      setDraft(structuredClone(migrated));
      setDirty(false);
      onToast(
        "Config imported",
        `Imported ${migrated.rules.length} categories into Rules.`,
        "success"
      );
    } catch (e) {
      onToast("Import failed", String(e), "error");
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
            Settings
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Changes apply immediately without restarting.
          </p>
        </div>
        <button
          onClick={save}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
            dirty
              ? "bg-sky-500 hover:bg-sky-400 text-zinc-950"
              : "bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          {dirty ? "Save Settings" : "Saved"}
        </button>
      </div>

      {/* Flat divider-separated settings sections (native desktop rhythm) */}
      <div className="divide-y divide-zinc-800/80 border-t border-zinc-800/80">
        {/* Appearance */}
        <section className="py-6 space-y-4">
          <h2 className="text-sm font-semibold text-zinc-100">Appearance</h2>

          <div>
            <label className="block text-xs text-zinc-400 mb-2">
              Theme
            </label>
            <div className="grid grid-cols-3 gap-2 max-w-md">
              {(
                [
                  ["dark", "Dark", Moon],
                  ["light", "Light", Sun],
                  ["system", "System", Monitor],
                ] as const
              ).map(([val, label, Icon]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => update({ theme: val })}
                  className={`flex items-center justify-center gap-2 py-2 rounded-lg border text-xs font-medium transition cursor-pointer ${
                    draft.theme === val
                      ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 cursor-pointer pt-1">
            <div>
              <div className="text-xs font-medium text-zinc-200">
                Windows 11 Mica backdrop
              </div>
              <div className="text-[11px] text-zinc-500">
                Uses native translucent window styling on Windows 11.
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.vibrancy_enabled}
              onChange={(e) => update({ vibrancy_enabled: e.target.checked })}
              className="accent-sky-500 w-4 h-4 cursor-pointer shrink-0"
            />
          </label>
        </section>

        {/* Storage & Conflicts */}
        <section className="py-6 space-y-5">
          <h2 className="text-sm font-semibold text-zinc-100">Destination & Conflicts</h2>

          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">
              Base destination folder (<code className="text-sky-300">{"{dest}"}</code>)
            </label>
            <div className="flex gap-2">
              <input
                value={draft.destination_base}
                onChange={(e) => update({ destination_base: e.target.value })}
                className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
              />
              <button
                onClick={browseDestBase}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Browse
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">
              When a file already exists at the destination
            </label>
            <select
              value={draft.default_conflict_policy}
              onChange={(e) =>
                update({ default_conflict_policy: e.target.value as ConflictPolicy })
              }
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-sky-500"
            >
              {(Object.keys(CONFLICT_POLICY_LABELS) as ConflictPolicy[]).map((k) => (
                <option key={k} value={k}>
                  {CONFLICT_POLICY_LABELS[k].label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-zinc-500 mt-1.5">
              {CONFLICT_POLICY_LABELS[draft.default_conflict_policy].description}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs text-zinc-400">
                Download stability check interval
              </label>
              <span className="text-xs font-mono text-zinc-300 tabular-nums">
                {draft.stability_delay_ms} ms
              </span>
            </div>
            <input
              type="range"
              min={250}
              max={3000}
              step={50}
              value={draft.stability_delay_ms}
              onChange={(e) => update({ stability_delay_ms: Number(e.target.value) })}
              className="w-full accent-sky-500"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              Waits until file size stops changing and the downloading app closes the file.
            </p>
          </div>
        </section>

        {/* Global Ignore List */}
        <section className="py-6 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Ignored Files</h2>
              <p className="text-xs text-zinc-500">
                Matching globs are skipped across all watched folders.
              </p>
            </div>
            <button
              onClick={() => update({ global_ignore_patterns: DEFAULT_IGNORES })}
              className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset defaults
            </button>
          </div>
          <textarea
            rows={3}
            value={draft.global_ignore_patterns.join(", ")}
            onChange={(e) =>
              update({
                global_ignore_patterns: e.target.value
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-3 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
          />
        </section>

        {/* Startup & Tray */}
        <section className="py-6 space-y-3.5">
          <h2 className="text-sm font-semibold text-zinc-100">Startup & Tray</h2>
          {(
            [
              ["start_on_boot", "Launch on Windows startup (minimized to tray)"],
              ["auto_start_watching", "Start watching enabled folders when opened"],
              ["start_minimized", "Start minimized to system tray"],
              ["minimize_to_tray_on_close", "Minimize to tray when closing the window"],
              ["notifications_enabled", "Show desktop notifications when files are sorted"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-xs text-zinc-300">{label}</span>
              <input
                type="checkbox"
                checked={draft[key]}
                onChange={(e) => update({ [key]: e.target.checked })}
                className="accent-sky-500 w-4 h-4 cursor-pointer"
              />
            </label>
          ))}
        </section>

        {/* Data & Migration */}
        <section className="py-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Data & Backup</h2>
            <p className="text-xs text-zinc-500">
              Open the app data folder or import an older config.json file.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={importLegacy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer"
            >
              <HistoryIcon className="w-3.5 h-3.5 text-zinc-400" />
              Import v1 config.json
            </button>
            <button
              onClick={() => api.openAppDataDir()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
              Open Data Folder
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
