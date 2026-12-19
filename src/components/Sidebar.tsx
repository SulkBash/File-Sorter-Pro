import {
  FolderCog,
  History,
  LayoutDashboard,
  Pause,
  Play,
  ScanSearch,
  Settings,
  SlidersHorizontal,
  Square,
  Zap,
} from "lucide-react";
import type { NavTab, WatcherStatus } from "../types";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  watcherStatus: WatcherStatus;
  rulesCount: number;
  foldersCount: number;
  conflictsCount: number;
  sortingBusy: boolean;
  onStartWatcher: () => void;
  onStopWatcher: () => void;
  onPauseWatcher: (minutes?: number) => void;
  onResumeWatcher: () => void;
  onSortNow: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  watcherStatus,
  rulesCount,
  foldersCount,
  conflictsCount,
  sortingBusy,
  onStartWatcher,
  onStopWatcher,
  onPauseWatcher,
  onResumeWatcher,
  onSortNow,
}: SidebarProps) {
  const isPaused = watcherStatus.running && !!watcherStatus.paused_until;

  const navItems: {
    id: NavTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: string | number;
    badgeWarn?: boolean;
  }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "folders", label: "Watched Folders", icon: FolderCog, badge: foldersCount },
    {
      id: "rules",
      label: "Rules",
      icon: SlidersHorizontal,
      badge: conflictsCount > 0 ? `${rulesCount} · !` : rulesCount,
      badgeWarn: conflictsCount > 0,
    },
    { id: "dry-run", label: "Dry-Run & Tester", icon: ScanSearch },
    { id: "history", label: "History & Undo", icon: History },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <aside className="w-60 shrink-0 border-r border-zinc-800/80 bg-zinc-950/90 flex flex-col justify-between select-none">
      <div>
        {/* Brand */}
        <div className="px-4 pt-5 pb-4 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center overflow-hidden">
            <img
              src="/logo.png"
              alt="File Sorter Pro"
              className="w-6 h-6 object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
          </div>
          <div>
            <div className="font-semibold text-sm tracking-tight text-zinc-100 leading-tight">
              File Sorter Pro
            </div>
            <div className="text-[11px] text-zinc-500">v2.0</div>
          </div>
        </div>

        {/* Watcher Status */}
        <div className="mx-3 mb-4 p-3 rounded-lg bg-zinc-900/70 border border-zinc-800/80">
          <div className="flex items-center gap-2 mb-2.5">
            <span
              className={`inline-block rounded-full h-2 w-2 shrink-0 ${
                isPaused
                  ? "bg-amber-400"
                  : watcherStatus.running
                    ? "bg-emerald-500"
                    : "bg-zinc-600"
              }`}
            />
            <span className="text-xs font-medium text-zinc-200 truncate">
              {isPaused
                ? `Paused until ${watcherStatus.paused_until}`
                : watcherStatus.running
                  ? `Watching ${watcherStatus.watched_count} folder${watcherStatus.watched_count === 1 ? "" : "s"}`
                  : "Watcher stopped"}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {!watcherStatus.running ? (
              <button
                onClick={onStartWatcher}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold text-xs transition cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                Start
              </button>
            ) : (
              <>
                {isPaused ? (
                  <button
                    onClick={onResumeWatcher}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 font-medium text-xs transition cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    Resume
                  </button>
                ) : (
                  <button
                    onClick={() => onPauseWatcher(15)}
                    title="Pause watching for 15 minutes"
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700/80 font-medium text-xs transition cursor-pointer"
                  >
                    <Pause className="w-3 h-3" />
                    15m
                  </button>
                )}
                <button
                  onClick={onStopWatcher}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-500/30 text-zinc-300 border border-zinc-700/80 font-medium text-xs transition cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop
                </button>
              </>
            )}
          </div>
        </div>

        {/* Navigation */}
        <nav className="px-2.5 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition cursor-pointer ${
                  active
                    ? "bg-sky-500/12 text-sky-300"
                    : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/70"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? "text-sky-400" : "text-zinc-500"}`} />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded font-medium tabular-nums ${
                      item.badgeWarn
                        ? "bg-amber-500/15 text-amber-300"
                        : active
                          ? "text-sky-300"
                          : "text-zinc-500"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Quick Action */}
      <div className="p-3 border-t border-zinc-800/70">
        <button
          onClick={onSortNow}
          disabled={sortingBusy}
          title="Runs a one-time sort across your enabled Watched Folders only"
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs transition cursor-pointer"
        >
          <Zap className="w-3.5 h-3.5 fill-current" />
          {sortingBusy ? "Sorting..." : `Sort Watched (${foldersCount})`}
        </button>
      </div>
    </aside>
  );
}
