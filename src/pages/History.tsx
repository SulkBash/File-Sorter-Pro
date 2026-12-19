import { useEffect, useState } from "react";
import {
  ExternalLink,
  Layers,
  List,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { api } from "../lib/api";
import { formatBytes, shortPath } from "../lib/format";
import type { AppConfig, HistoryBatch, HistoryOperation } from "../types";

interface HistoryProps {
  config: AppConfig;
  refreshNonce: number;
  onUndoOp: (opId: string) => Promise<void>;
  onUndoBatch: (batchId: string) => Promise<void>;
  onCleared: () => void;
}

export function History({
  config,
  refreshNonce,
  onUndoOp,
  onUndoBatch,
  onCleared,
}: HistoryProps) {
  const [view, setView] = useState<"operations" | "batches">("operations");
  const [search, setSearch] = useState("");
  const [ruleFilter, setRuleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [ops, setOps] = useState<HistoryOperation[]>([]);
  const [batches, setBatches] = useState<HistoryBatch[]>([]);

  const load = async () => {
    const [o, b] = await Promise.all([
      api.queryHistory({
        search: search || undefined,
        ruleName: ruleFilter || undefined,
        status: statusFilter || undefined,
        limit: 200,
      }),
      api.queryBatches(50),
    ]);
    setOps(o);
    setBatches(b);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, ruleFilter, statusFilter, refreshNonce]);

  const handleClear = async () => {
    await api.clearHistory();
    onCleared();
    await load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
            History & Undo
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Search past moves and restore individual files or entire batches.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-zinc-900 border border-zinc-800">
            <button
              onClick={() => setView("operations")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                view === "operations"
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Operations
            </button>
            <button
              onClick={() => setView("batches")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                view === "batches"
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Batches ({batches.length})
            </button>
          </div>
          <button
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-500/30 border border-zinc-800 text-xs font-medium text-zinc-400 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      {view === "operations" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search filenames, source, or destination..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-sky-500"
              />
            </div>
            <select
              value={ruleFilter}
              onChange={(e) => setRuleFilter(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
            >
              <option value="">All Rules</option>
              {config.rules.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="success">Succeeded</option>
              <option value="duplicate_skipped">Duplicate Skipped</option>
              <option value="duplicate_trashed">Duplicate Recycled</option>
              <option value="skipped">Skipped</option>
              <option value="failed">Failed</option>
            </select>
          </div>

          <div className="rounded-lg bg-zinc-900/40 border border-zinc-800/80 overflow-hidden">
            {ops.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500">
                No matching history records found.
              </div>
            ) : (
              <div className="max-h-[calc(100vh-260px)] overflow-y-auto divide-y divide-zinc-800/60">
                {ops.map((op) => (
                  <div
                    key={op.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-zinc-900/80 transition"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: op.rule_color }}
                        />
                        <span className="text-xs font-medium text-zinc-100 truncate">
                          {op.file_name}
                        </span>
                        <span className="text-[11px] text-zinc-400">
                          {op.rule_name}
                        </span>
                        <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                          {op.action}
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
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5 font-mono truncate">
                        {shortPath(op.source_path, 45)}
                        {op.destination_path ? ` → ${shortPath(op.destination_path, 48)}` : ""}
                      </div>
                      {op.message && (
                        <div className="text-[11px] text-zinc-400 mt-0.5">{op.message}</div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right hidden sm:block">
                        <div className="text-[11px] text-zinc-400 tabular-nums">
                          {formatBytes(op.file_size)}
                        </div>
                        <div className="text-[10px] text-zinc-500 tabular-nums">
                          {op.timestamp}
                        </div>
                      </div>
                      {op.destination_path && !op.undone && op.status === "success" && (
                        <button
                          onClick={() => api.revealInExplorer(op.destination_path!)}
                          title="Reveal in Explorer"
                          className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!op.undone &&
                        op.status === "success" &&
                        (op.action === "move" || op.action === "copy") && (
                          <button
                            onClick={() => onUndoOp(op.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-amber-500/15 hover:text-amber-300 text-zinc-200 text-xs font-medium cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Undo
                          </button>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="rounded-lg bg-zinc-900/40 border border-zinc-800/80 overflow-hidden divide-y divide-zinc-800/60">
          {batches.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">
              No sort batches recorded yet.
            </div>
          ) : (
            batches.map((b) => (
              <div
                key={b.id}
                className="px-4 py-3.5 flex items-center justify-between gap-4 hover:bg-zinc-900/80 transition"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-100">
                      {b.total_files} file{b.total_files === 1 ? "" : "s"} organized
                    </span>
                    <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                      {b.trigger.replace("_", " ")}
                    </span>
                    {b.undone && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium">
                        Undone
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
                    {b.created_at} · {formatBytes(b.total_bytes)}
                  </div>
                </div>

                {!b.undone && b.total_files > 0 && (
                  <button
                    onClick={() => onUndoBatch(b.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-amber-500/15 hover:text-amber-300 text-zinc-200 text-xs font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Undo Batch
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
