import { Folder, History, House, ScanSearch, Settings, SlidersHorizontal } from "lucide-react";
import type { NavTab, WatcherStatus } from "../types";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  watcherStatus: WatcherStatus;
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
  foldersCount,
  conflictsCount,
  sortingBusy,
  onStartWatcher,
  onStopWatcher,
  onPauseWatcher,
  onResumeWatcher,
  onSortNow,
}: SidebarProps) {
  const { running, paused_until, watched_count } = watcherStatus;
  const items = [
    ["dashboard", "Overview", House],
    ["folders", "Watched folders", Folder],
    ["rules", "Rules", SlidersHorizontal],
    ["dry-run", "Preview", ScanSearch],
    ["history", "History", History],
    ["settings", "Settings", Settings],
  ] as const;

  return (
    <aside className="w-52 shrink-0 border-r border-zinc-800 bg-zinc-900/65 flex flex-col select-none overflow-y-auto">
      <div className="flex items-center gap-2.5 px-5 py-6 text-sm font-semibold">
        <img src="/logo.png" alt="" className="size-6 object-contain" />
        File Sorter Pro
      </div>
      <nav className="px-2.5 space-y-1 mb-auto" aria-label="Main">
        {items.map(([id, label, Icon]) => (
          <button
            key={id}
            aria-current={activeTab === id ? "page" : undefined}
            onClick={() => onSelectTab(id)}
            className="flex items-center gap-3 w-full rounded-md px-3 py-2.5 text-sm text-zinc-300 cursor-pointer hover:bg-zinc-800/60 aria-[current=page]:bg-sky-500/12 aria-[current=page]:text-sky-300 aria-[current=page]:font-medium"
          >
            <Icon className="size-4" />
            {label}
            {id === "rules" && conflictsCount > 0 && (
              <span className="ml-auto text-xs text-amber-300" title="Rule conflicts">
                {conflictsCount} <span className="sr-only">conflicts</span>
              </span>
            )}
          </button>
        ))}
      </nav>

      <div className="p-4 space-y-3 text-xs">
        <div role="status" className="font-medium">
          {!running ? "Watcher stopped" : paused_until ? `Paused until ${paused_until}`
            : `Watching ${watched_count} folder${watched_count === 1 ? "" : "s"}`}
        </div>
        <div className="flex gap-2">
          {!running ? (
            <button className="btn flex-1" onClick={onStartWatcher}>Start watching</button>
          ) : (
            <>
              {paused_until ? (
                <button className="btn flex-1" onClick={onResumeWatcher}>Resume</button>
              ) : (
                <button className="btn flex-1" onClick={() => onPauseWatcher(15)}>Pause 15 min</button>
              )}
              <button className="btn" onClick={onStopWatcher}>Stop</button>
            </>
          )}
        </div>
        {foldersCount > 0 && (
          <div className="border-t border-zinc-800 pt-4">
            <button
              className="btn btn-primary w-full"
              onClick={onSortNow}
              disabled={sortingBusy}
              title="Sort all enabled folders once"
            >
              {sortingBusy ? "Sorting..." : `Sort ${foldersCount} folder${foldersCount === 1 ? "" : "s"} now`}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
