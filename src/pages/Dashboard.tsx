import {
  ArrowRight,
  ExternalLink,
  FolderOpen,
  Info,
  RotateCcw,
  ScanSearch,
} from "lucide-react";
import { api } from "../lib/api";
import { formatBytes, formatShortDate, shortPath } from "../lib/format";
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
  const maxCatCount = Math.max(
    1,
    ...(stats?.categories.map((c) => c.file_count) ?? [1])
  );

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
            Dashboard
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Overview of organized files and recent activity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate("dry-run")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium transition cursor-pointer"
          >
            <ScanSearch className="w-3.5 h-3.5 text-zinc-400" />
            Dry-Run Preview
          </button>
          <button
            onClick={() => api.revealInExplorer(config.destination_base)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium transition cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
            Destination Folder
          </button>
        </div>
      </div>

      {/* Legacy Migration Banner */}
      {migratedBanner && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-lg bg-zinc-900 border border-sky-500/30">
          <div className="flex items-center gap-3">
            <Info className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="text-xs text-zinc-200">
              Imported your previous settings and custom folders into Rules.
            </div>
          </div>
          <button
            onClick={onDismissMigrated}
            className="text-xs font-medium text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Watcher Errors */}
      {watcherStatus.errors.length > 0 && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 space-y-1">
          <div className="font-semibold">Watcher Warnings</div>
          {watcherStatus.errors.map((e, i) => (
            <div key={i}>• {e}</div>
          ))}
        </div>
      )}

      {/* Flat Unified Metric Strip (separated by hairlines, not 4 boxed cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-zinc-800/80 divide-y lg:divide-y-0 lg:divide-x divide-zinc-800/80">
        <div className="py-4 pr-5">
          <div className="text-xs text-zinc-400">Files Organized</div>
          <div className="text-2xl font-semibold text-zinc-50 mt-1 tabular-nums">
            {stats?.total_sorted ?? 0}
          </div>
          <div className="text-[11px] text-zinc-500 mt-1">
            {stats?.sorted_today ?? 0} today · {stats?.sorted_last_7_days ?? 0} this week
          </div>
        </div>

        <div className="py-4 lg:px-5">
          <div className="text-xs text-zinc-400">Data Organized</div>
          <div className="text-2xl font-semibold text-zinc-50 mt-1 tabular-nums">
            {formatBytes(stats?.total_bytes_organized ?? 0)}
          </div>
          <div className="text-[11px] text-zinc-500 mt-1">
            Across {stats?.categories.length ?? 0} categories
          </div>
        </div>

        <div className="py-4 pr-5 lg:px-5">
          <div className="text-xs text-zinc-400">Duplicates Handled</div>
          <div className="text-2xl font-semibold text-zinc-50 mt-1 tabular-nums">
            {stats?.duplicates_handled ?? 0}
          </div>
          <div className="text-[11px] text-zinc-500 mt-1">
            Matched by file content
          </div>
        </div>

        <div className="py-4 lg:pl-5">
          <div className="text-xs text-zinc-400">Active Rules</div>
          <div className="text-2xl font-semibold text-zinc-50 mt-1 tabular-nums">
            {stats?.active_rules ?? config.rules.filter((r) => r.enabled).length}
          </div>
          <div className="text-[11px] text-zinc-500 mt-1">
            {stats?.active_folders ?? config.watched_folders.filter((f) => f.enabled).length}{" "}
            watched folder(s) enabled
          </div>
        </div>
      </div>

      {/* Asymmetric Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        {/* 7-Day Activity */}
        <div className="lg:col-span-3 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Last 7 Days</h2>
            <p className="text-xs text-zinc-500">Files sorted per day</p>
          </div>
          <div className="h-40 flex items-end justify-between gap-3 pt-4 border-b border-zinc-800/80 pb-2">
            {(stats?.daily_activity ?? []).map((day) => {
              const pct = Math.max(6, Math.round((day.file_count / maxDayCount) * 100));
              return (
                <div
                  key={day.date}
                  className="flex-1 flex flex-col items-center gap-1.5 group h-full justify-end"
                >
                  <div className="text-[11px] font-medium text-zinc-400 group-hover:text-sky-300 tabular-nums transition">
                    {day.file_count > 0 ? day.file_count : ""}
                  </div>
                  <div className="w-full max-w-[40px] flex-1 flex items-end">
                    <div
                      title={`${day.date}: ${day.file_count} files (${formatBytes(day.total_bytes)})`}
                      style={{ height: `${day.file_count === 0 ? 3 : pct}%` }}
                      className={`w-full rounded-t-sm transition-colors ${
                        day.file_count > 0
                          ? "bg-sky-500/85 group-hover:bg-sky-400"
                          : "bg-zinc-800"
                      }`}
                    />
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {formatShortDate(day.date)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Category Breakdown */}
        <div className="lg:col-span-2 space-y-4 flex flex-col">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Top Rules</h2>
            <p className="text-xs text-zinc-500">Volume by matched rule</p>
          </div>
          {!stats || stats.categories.length === 0 ? (
            <div className="flex-1 flex items-center text-xs text-zinc-500">
              No files sorted yet.
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto max-h-40 pr-1">
              {stats.categories.map((cat) => {
                const widthPct = Math.max(8, Math.round((cat.file_count / maxCatCount) * 100));
                return (
                  <div key={cat.rule_name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-zinc-200 truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat.rule_color }}
                        />
                        <span className="truncate">{cat.rule_name}</span>
                      </span>
                      <span className="text-zinc-400 tabular-nums shrink-0 ml-2">
                        {cat.file_count} · {formatBytes(cat.total_bytes)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-800/90 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: cat.rule_color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity */}
      <div className="space-y-3 pt-2 border-t border-zinc-800/80">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Recent Activity</h2>
            <p className="text-xs text-zinc-500">Most recent file moves and actions</p>
          </div>
          <button
            onClick={() => onNavigate("history")}
            className="text-xs font-medium text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer"
          >
            View all
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {!stats || stats.recent_operations.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-lg">
            No recent activity yet.
          </div>
        ) : (
          <div className="border border-zinc-800/80 rounded-lg bg-zinc-900/40 divide-y divide-zinc-800/60 overflow-hidden">
            {stats.recent_operations.map((op) => (
              <div
                key={op.id}
                className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-zinc-900/80 transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: op.rule_color }}
                    />
                    <span className="text-xs font-medium text-zinc-100 truncate">
                      {op.file_name}
                    </span>
                    <span className="text-[11px] text-zinc-400 shrink-0">
                      {op.rule_name}
                    </span>
                    {op.undone && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium">
                        Undone
                      </span>
                    )}
                    {op.status === "failed" && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 font-medium">
                        Failed
                      </span>
                    )}
                    {op.status.startsWith("duplicate") && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-medium">
                        Duplicate
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 truncate font-mono">
                    {op.destination_path
                      ? `${shortPath(op.source_path, 38)} → ${shortPath(op.destination_path, 45)}`
                      : op.message || op.source_path}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] text-zinc-500 tabular-nums hidden md:inline mr-1">
                    {formatBytes(op.file_size)} · {op.timestamp.slice(11, 19)}
                  </span>
                  {op.destination_path && !op.undone && op.status === "success" && (
                    <button
                      onClick={() => api.revealInExplorer(op.destination_path!)}
                      title="Reveal in Windows Explorer"
                      className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {!op.undone && op.status === "success" && (op.action === "move" || op.action === "copy") && (
                    <button
                      onClick={() => onUndoOp(op.id)}
                      title="Undo this operation"
                      className="p-1.5 rounded-md hover:bg-amber-500/15 text-zinc-400 hover:text-amber-300 transition cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
