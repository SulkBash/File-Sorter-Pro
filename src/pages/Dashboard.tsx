import { FolderOpen, RotateCcw } from "lucide-react";
import { api } from "../lib/api";
import { formatBytes, formatShortDate } from "../lib/format";
import type { AppConfig, DashboardStats, NavTab, WatcherStatus } from "../types";

interface DashboardProps {
  config: AppConfig;
  stats: DashboardStats | null;
  watcherStatus: WatcherStatus;
  migratedBanner: boolean;
  onDismissMigrated: () => void;
  onNavigate: (tab: NavTab) => void;
  onUndoOp: (opId: string) => void;
}

export function Dashboard({
  config,
  stats,
  watcherStatus,
  migratedBanner,
  onDismissMigrated,
  onNavigate,
  onUndoOp,
}: DashboardProps) {
  const maxDayCount = Math.max(
    1,
    ...(stats?.daily_activity.map((d) => d.file_count) ?? [1])
  );
  const recent = stats?.recent_operations ?? [];
  const folders = config.watched_folders.filter((folder) => folder.enabled).length;
  const rules = config.rules.filter((rule) => rule.enabled).length;

  return (
    <div className="space-y-7 text-xs">
      <header className="flex items-center justify-between gap-5">
        <h1 className="text-xl font-semibold">Overview</h1>
        {folders > 0 && rules > 0 && (
          <button className="btn" onClick={() => onNavigate("dry-run")}>Preview sort</button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-zinc-400">
        <button className="flex min-w-0 items-center gap-2 cursor-pointer hover:underline"
          title={config.destination_base}
          onClick={() => api.revealInExplorer(config.destination_base)}>
          <FolderOpen className="size-4 shrink-0" />
          Destination
          <span className="truncate text-zinc-100">{config.destination_base}</span>
        </button>
        <button className="cursor-pointer hover:underline" onClick={() => onNavigate("folders")}>
          {folders} enabled folder{folders === 1 ? "" : "s"}
        </button>
        <button className="cursor-pointer hover:underline" onClick={() => onNavigate("rules")}>
          {rules} active rule{rules === 1 ? "" : "s"}
        </button>
      </div>

      {migratedBanner && (
        <div className="flex justify-between gap-4">
          Imported your previous settings and custom folders.
          <button className="cursor-pointer text-sky-400" onClick={onDismissMigrated}>Dismiss</button>
        </div>
      )}
      {watcherStatus.errors.map((error, index) => (
        <p key={index} role="alert" className="text-rose-300 break-words">{error}</p>
      ))}

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold">Recent activity</h2>
          <button className="text-sky-400 hover:underline cursor-pointer" onClick={() => onNavigate("history")}>
            View history
          </button>
        </div>
        {recent.length === 0 ? (
          <div className="border-y border-zinc-800 py-6 space-y-3">
            <p className="text-zinc-400">
              {!folders ? "Choose a folder to sort." : !rules ? "Enable a rule to start sorting." :
                "No files sorted yet. Preview a sort to see where your files will go."}
            </p>
            {(!folders || !rules) && (
              <button className="btn" onClick={() => onNavigate(!folders ? "folders" : "rules")}>
                {!folders ? "Manage folders" : "Manage rules"}
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-zinc-800 border-y border-zinc-800">
            {recent.slice(0, 5).map((op) => (
              <li key={op.id} className="grid grid-cols-[minmax(0,1fr)_16%_5rem_5rem_4rem] items-center gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex gap-2 items-baseline">
                    <span className="truncate font-medium text-sm" title={op.source_path}>{op.file_name}</span>
                    {op.undone ? <span className="text-amber-300">Undone</span> :
                      op.status !== "success" && (
                        <span className={op.status === "failed" ? "text-rose-300" : "text-zinc-400"}>
                          {op.status === "duplicate_trashed" ? "Duplicate recycled" :
                            op.status === "duplicate_skipped" ? "Duplicate skipped" :
                            op.status === "failed" ? "Failed" : "Skipped"}
                        </span>
                      )}
                  </div>
                  <div className="truncate text-zinc-400" title={op.status === "failed" ? op.message || op.source_path : op.destination_path || op.message || op.source_path}>
                    {op.status === "failed" ? op.message || op.source_path : op.destination_path || op.message || op.source_path}
                  </div>
                </div>
                <span className="truncate" title={op.rule_name}>{op.rule_name}</span>
                <span className="text-right text-zinc-400 tabular-nums">{formatBytes(op.file_size)}</span>
                <time className="text-right text-zinc-400 tabular-nums text-[12px]" title={op.timestamp}>
                  {formatShortDate(op.timestamp.slice(0, 10))}
                  <br />
                  {op.timestamp.slice(11, 16)}
                </time>
                <div className="flex justify-end">
                  {op.destination_path && !op.undone && op.status === "success" && (
                    <button className="p-2 hover:bg-zinc-800 rounded cursor-pointer" title="Show in Explorer"
                      onClick={() => api.revealInExplorer(op.destination_path!)}>
                      <FolderOpen className="size-4" />
                    </button>
                  )}
                  {!op.undone && op.status === "success" && ["move", "copy"].includes(op.action) && (
                    <button className="p-2 hover:bg-zinc-800 rounded cursor-pointer" title={`Undo ${op.action}`}
                      onClick={() => onUndoOp(op.id)}>
                      <RotateCcw className="size-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {stats && stats.total_sorted > 0 && (
        <div className="grid grid-cols-2 gap-10 tabular-nums">
          <section>
            <h2 className="text-sm font-semibold">Files sorted in the last 7 days</h2>
            <p className="text-zinc-400 mt-1">{stats.sorted_last_7_days} total, {stats.sorted_today} today</p>
            <div className="flex gap-2 mt-4">
              {stats.daily_activity.map((day) => (
                <div key={day.date} className="flex-1 text-center text-zinc-400 text-[12px]"
                  title={`${day.date} - ${formatBytes(day.total_bytes)}`}>
                  <div className="flex flex-col justify-end items-center h-24 border-b border-zinc-700 mb-1">
                    {day.file_count}
                    <div className="w-2/3 max-w-8 bg-sky-500/80 mt-1"
                      style={{ height: 68 * day.file_count / maxDayCount }} />
                  </div>
                  {formatShortDate(day.date)}
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 className="text-sm font-semibold">Files by rule</h2>
            <p className="text-zinc-400 mt-1">
              {stats.total_sorted} sorted ({formatBytes(stats.total_bytes_organized)}), {stats.duplicates_handled} duplicates
            </p>
            <ul className="mt-3 divide-y divide-zinc-800">
              {stats.categories.map((cat) => (
                <li key={cat.rule_name} className="flex items-center gap-2 py-1.5">
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: cat.rule_color }} />
                  <span className="truncate flex-1">{cat.rule_name}</span>
                  {cat.file_count}
                  <span className="w-20 text-right text-zinc-400">{formatBytes(cat.total_bytes)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
