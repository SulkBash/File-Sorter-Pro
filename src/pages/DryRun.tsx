import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatBytes, shortPath } from "../lib/format";
import type { AppConfig, PlannedAction, RuleTestResult } from "../types";

interface DryRunProps {
  config: AppConfig;
  initialFolderId?: string | null;
  onApplied: () => void;
  onToast: (
    title: string,
    description?: string,
    variant?: "success" | "info" | "warning" | "error"
  ) => void;
}

export function DryRun({
  config,
  initialFolderId,
  onApplied,
  onToast,
}: DryRunProps) {
  const [folderFilter, setFolderFilter] = useState<string>(initialFolderId ?? "all");
  const [plans, setPlans] = useState<PlannedAction[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);

  const [testPath, setTestPath] = useState("");
  const [testResult, setTestResult] = useState<RuleTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  const runPreview = async (fId = folderFilter) => {
    setLoading(true);
    try {
      const res = await api.previewSort(fId === "all" ? undefined : fId);
      setPlans(res);
      setSelectedIds(new Set(res.filter((p) => !p.will_skip).map((p) => p.id)));
    } catch (e) {
      onToast("Preview failed", String(e), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialFolderId) {
      setFolderFilter(initialFolderId);
      runPreview(initialFolderId);
    } else {
      runPreview("all");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFolderId]);

  const toggleAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(plans.map((p) => p.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const applySelected = async () => {
    const chosen = plans.filter((p) => selectedIds.has(p.id));
    if (chosen.length === 0) return;
    setApplying(true);
    try {
      const summary = await api.executeSort(chosen);
      onToast(
        "Applied selected changes",
        `${summary.succeeded} succeeded · ${summary.skipped} skipped · ${summary.failed} failed`,
        summary.failed > 0 ? "warning" : "success"
      );
      onApplied();
      await runPreview();
    } catch (e) {
      onToast("Execution failed", String(e), "error");
    } finally {
      setApplying(false);
    }
  };

  const pickAndTestFile = async () => {
    const picked = await api.pickFile("Pick any file to test against your rules");
    if (!picked) return;
    setTestPath(picked);
    await runFileTest(picked);
  };

  const runFileTest = async (pathStr = testPath) => {
    if (!pathStr.trim()) return;
    setTesting(true);
    try {
      const res = await api.testFile(pathStr.trim());
      setTestResult(res);
    } catch (e) {
      onToast("Test failed", String(e), "error");
      setTestResult(null);
    } finally {
      setTesting(false);
    }
  };

  const actionableCount = plans.filter((p) => selectedIds.has(p.id)).length;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">Preview</h1>
        <div className="flex items-center gap-2">
          <select
            value={folderFilter}
            onChange={(e) => {
              setFolderFilter(e.target.value);
              runPreview(e.target.value);
            }}
            className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
          >
            <option value="all">All watched folders</option>
            {config.watched_folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => runPreview()}
            disabled={loading}
            className="btn"
          >
            Refresh
          </button>
          <button
            onClick={applySelected}
            disabled={applying || actionableCount === 0}
            className="btn btn-primary"
          >
            {applying ? "Applying..." : `Apply selected (${actionableCount})`}
          </button>
        </div>
      </div>

      {/* Preview Table */}
      <div className="border-y border-zinc-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-800/80 flex items-center justify-between text-xs text-zinc-400">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={plans.length > 0 && selectedIds.size === plans.length}
              onChange={(e) => toggleAll(e.target.checked)}
              className="accent-sky-500"
            />
            <span>
              {plans.length} pending file{plans.length === 1 ? "" : "s"}
            </span>
          </label>
          <span className="tabular-nums">
            Selected size:{" "}
            {formatBytes(
              plans
                .filter((p) => selectedIds.has(p.id))
                .reduce((acc, p) => acc + p.file_size, 0)
            )}
          </span>
        </div>

        {plans.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            {loading
              ? "Scanning watched folders..."
              : "No pending files match your enabled rules."}
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto divide-y divide-zinc-800/60">
            {plans.map((p) => (
              <div
                key={p.id}
                className={`px-4 py-2.5 flex items-center gap-3 hover:bg-zinc-900/80 transition ${
                  p.will_skip ? "opacity-60" : ""
                }`}
              >
                <input
                  type="checkbox"
                  aria-label={p.file_name}
                  checked={selectedIds.has(p.id)}
                  onChange={() => toggleOne(p.id)}
                  className="accent-sky-500 cursor-pointer"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-zinc-100 truncate">
                      {p.file_name}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[12px] text-zinc-300">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: p.rule_color }}
                      />
                      {p.rule_name}
                    </span>
                    <span className="text-xs text-zinc-400">
                      {p.action_kind.replace("_", " ")}
                    </span>
                    {p.is_exact_duplicate && (
                      <span className="text-xs text-amber-300">
                        Duplicate
                      </span>
                    )}
                    {p.detected_mime && (
                      <span className="text-[12px] font-mono text-zinc-500">
                        {p.detected_mime}
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] text-zinc-400 mt-0.5 truncate font-mono">
                    {p.destination_path
                      ? `→ ${shortPath(p.destination_path, 78)}`
                      : p.conflict_note ?? "No destination"}
                  </div>
                  {p.destination_path && p.conflict_note && (
                    <div className="text-[12px] text-amber-300/90 mt-0.5">
                      {p.conflict_note}
                    </div>
                  )}
                </div>
                <span className="text-[12px] text-zinc-500 tabular-nums shrink-0">
                  {formatBytes(p.file_size)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rule tester */}
      <section className="pt-6 border-t border-zinc-800/80 space-y-4">
        <h2 className="text-sm font-semibold text-zinc-100">Rule tester</h2>

        <div className="flex gap-2">
          <input
            value={testPath}
            onChange={(e) => setTestPath(e.target.value)}
            placeholder="Paste a file path or choose a file..."
            className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
          />
          <button
            onClick={pickAndTestFile}
            className="btn"
          >
            Choose file
          </button>
          <button
            onClick={() => runFileTest()}
            disabled={testing || !testPath.trim()}
            className="btn btn-primary"
          >
            {testing ? "Testing..." : "Test file"}
          </button>
        </div>

        {testResult && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-lg bg-zinc-900/60 border border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-zinc-100">
                  {testResult.file.file_name}
                </div>
                <div className="text-zinc-500 font-mono text-[12px]">
                  {formatBytes(testResult.file.size_bytes)} ·{" "}
                  {testResult.file.extension || "no ext"} ·{" "}
                  <span className="text-zinc-300">
                    {testResult.file.detected_mime ?? "plain text / unrecognized"}
                  </span>
                </div>
              </div>
              {testResult.ignored_by_pattern ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/15 text-amber-300 font-medium">
                  Ignored by {testResult.ignored_by_pattern}
                </span>
              ) : testResult.matched_plan ? (
                <div className="text-right">
                  <div className="text-emerald-400 font-semibold">
                    Matched: {testResult.matched_plan.rule_name} (
                    {testResult.matched_plan.action_kind})
                  </div>
                  {testResult.matched_plan.destination_path && (
                    <div className="text-zinc-400 font-mono text-[12px]">
                      → {testResult.matched_plan.destination_path}
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-zinc-400">
                  No rule matched (file stays in place)
                </span>
              )}
            </div>

            {testResult.traces.length > 0 && (
              <div className="max-h-64 overflow-y-auto divide-y divide-zinc-800/60">
                {testResult.traces.map((tr) => (
                  <div
                    key={tr.rule_id}
                    className="py-3 text-xs"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-medium text-zinc-100 flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: tr.rule_color }}
                        />
                        {tr.rule_name}
                        {!tr.enabled && (
                          <span className="text-[12px] text-zinc-500">(disabled)</span>
                        )}
                      </span>
                      {tr.matched ? "Matched" : "Not matched"}
                    </div>
                    <div className="space-y-0.5">
                      {tr.conditions.map((c, idx) => (
                        <div
                          key={idx}
                          className={`text-[12px] flex items-center gap-1.5 ${
                            c.matched ? "text-emerald-300" : "text-zinc-500"
                          }`}
                        >
                          <span>{c.matched ? "✓" : "✗"}</span>
                          <span className="truncate">{c.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
