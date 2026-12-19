import { useState } from "react";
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
    const next = {
      ...draft,
      global_ignore_patterns: draft.global_ignore_patterns.map((s) => s.trim()).filter(Boolean),
    };
    await onSaveConfig(next);
    setDraft(next);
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
      <div className="sticky -top-7 bg-zinc-950 py-3 -mt-3 flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">Settings</h1>
        <button onClick={save} disabled={!dirty} className="btn btn-primary">Save changes</button>
      </div>

      <div className="divide-y divide-zinc-800 border-t border-zinc-800">
        <section className="py-5 space-y-4">
          <h2 className="text-sm font-semibold">Appearance</h2>
          <label className="flex items-center justify-between gap-4 text-xs">
            Theme
            <select
              value={draft.theme}
              onChange={(e) => update({ theme: e.target.value as AppConfig["theme"] })}
              className="bg-zinc-900 border border-zinc-700 rounded-md px-3 py-1.5"
            >
              <option value="system">Use system setting</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-4 cursor-pointer text-xs">
            Use a translucent backdrop on Windows 11
            <input
              type="checkbox"
              checked={draft.vibrancy_enabled}
              onChange={(e) => update({ vibrancy_enabled: e.target.checked })}
              className="accent-sky-500 w-4 h-4 cursor-pointer shrink-0"
            />
          </label>
        </section>

        {/* Storage & Conflicts */}
        <section className="py-5 space-y-5">
          <h2 className="text-sm font-semibold text-zinc-100">Sorting</h2>

          <div>
            <label htmlFor="destination" className="block text-xs text-zinc-400 mb-1.5">
              Destination folder (<code className="text-sky-300">{"{dest}"}</code>)
            </label>
            <div className="flex gap-2">
              <input
                id="destination"
                value={draft.destination_base}
                onChange={(e) => update({ destination_base: e.target.value })}
                className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-sky-500"
              />
              <button
                onClick={browseDestBase}
                className="btn"
              >
                Browse
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="policy" className="block text-xs text-zinc-400 mb-1.5">
              When a file already exists at the destination
            </label>
            <select
              id="policy"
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
            <p className="text-[12px] text-zinc-500 mt-1.5">
              {CONFLICT_POLICY_LABELS[draft.default_conflict_policy].description}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="delay" className="text-xs text-zinc-400">
                Time between file size checks
              </label>
              <span className="text-xs text-zinc-300 tabular-nums">
                {draft.stability_delay_ms} ms
              </span>
            </div>
            <input
              type="range"
              min={250}
              max={3000}
              step={50}
              id="delay"
              value={draft.stability_delay_ms}
              onChange={(e) => update({ stability_delay_ms: Number(e.target.value) })}
              className="w-full accent-sky-500"
            />
            <p className="text-[12px] text-zinc-500 mt-1">
              Waits until file size stops changing and the downloading app closes the file.
            </p>
          </div>
        </section>

        {/* Global Ignore List */}
        <section className="py-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Ignored files</h2>
              <p className="text-xs text-zinc-500">
                Separate patterns with commas. These apply to all watched folders.
              </p>
            </div>
            <button
              onClick={() => update({ global_ignore_patterns: DEFAULT_IGNORES })}
              className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Reset defaults
            </button>
          </div>
          <textarea
            aria-label="Ignored file patterns"
            rows={3}
            value={draft.global_ignore_patterns.join(",")}
            onChange={(e) =>
              update({
                global_ignore_patterns: e.target.value.split(","),
              })
            }
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-3 text-xs text-zinc-200 focus:outline-none focus:border-sky-500"
          />
        </section>

        {/* Startup and notifications */}
        <section className="py-5 space-y-3.5">
          <h2 className="text-sm font-semibold text-zinc-100">Startup and notifications</h2>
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
        <section className="py-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">App data</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={importLegacy}
              className="btn"
            >
              Import v1 settings
            </button>
            <button
              onClick={() => api.openAppDataDir()}
              className="btn"
            >
              Open data folder
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
