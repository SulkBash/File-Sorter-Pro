import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Download,
  FolderOpen,
  Layers,
  Package,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "../lib/api";
import {
  CONFLICT_POLICY_LABELS,
  RULE_COLORS,
  TEMPLATE_TOKENS,
} from "../lib/format";
import type {
  AppConfig,
  CompareOp,
  Condition,
  ConflictPolicy,
  MatchMode,
  Rule,
  RuleAction,
  RuleConflict,
  RulePreset,
} from "../types";

interface RulesProps {
  config: AppConfig;
  conflicts: RuleConflict[];
  onSaveConfig: (cfg: AppConfig) => Promise<void>;
  onToast: (
    title: string,
    description?: string,
    variant?: "success" | "info" | "warning" | "error"
  ) => void;
}

const MB = 1024 * 1024;

function conditionSummary(c: Condition): string {
  switch (c.type) {
    case "extension":
      return `Ext: ${c.values.slice(0, 4).join(" ")}${c.values.length > 4 ? ` +${c.values.length - 4}` : ""}`;
    case "filename_contains":
      return `Contains "${c.value}"`;
    case "filename_glob":
      return `Glob ${c.pattern}`;
    case "filename_regex":
      return `Regex /${c.pattern}/`;
    case "file_size":
      return `Size ${c.operator} ${Math.round(c.bytes / MB)} MB`;
    case "file_age_days":
      return `Age ${c.operator} ${c.days}d`;
    case "mime_type":
      return `MIME ${c.prefixes.join(", ")}`;
  }
}

export function Rules({
  config,
  conflicts,
  onSaveConfig,
  onToast,
}: RulesProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    config.rules[0]?.id ?? null
  );
  const [draft, setDraft] = useState<Rule | null>(
    config.rules[0] ? structuredClone(config.rules[0]) : null
  );
  const [dirty, setDirty] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [presets, setPresets] = useState<RulePreset[]>([]);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");

  useEffect(() => {
    if (!selectedId && config.rules.length > 0) {
      setSelectedId(config.rules[0].id);
      setDraft(structuredClone(config.rules[0]));
      setDirty(false);
    } else if (selectedId) {
      const found = config.rules.find((r) => r.id === selectedId);
      if (found && !dirty) {
        setDraft(structuredClone(found));
      } else if (!found) {
        const first = config.rules[0] ?? null;
        setSelectedId(first?.id ?? null);
        setDraft(first ? structuredClone(first) : null);
        setDirty(false);
      }
    }
  }, [config.rules, selectedId, dirty]);

  const selectRule = (rule: Rule) => {
    setSelectedId(rule.id);
    setDraft(structuredClone(rule));
    setDirty(false);
  };

  const patchDraft = (patch: Partial<Rule>) => {
    if (!draft) return;
    setDraft({ ...draft, ...patch });
    setDirty(true);
  };

  const saveDraft = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      onToast("Rule name required", "Enter a name for this rule.", "warning");
      return;
    }
    const cleanedConditions = draft.conditions.map((c) => {
      if (c.type === "extension") {
        const cleaned = Array.from(
          new Set(
            c.values
              .map((v) => v.trim().toLowerCase())
              .filter(Boolean)
              .map((v) => (v.startsWith(".") ? v : `.${v}`))
          )
        );
        return { ...c, values: cleaned };
      }
      return c;
    });

    const finalRule: Rule = {
      ...draft,
      name: draft.name.trim(),
      conditions: cleanedConditions,
    };

    const updated = config.rules.map((r) => (r.id === finalRule.id ? finalRule : r));
    await onSaveConfig({ ...config, rules: updated });
    setDraft(structuredClone(finalRule));
    setDirty(false);
    onToast("Rule saved", `"${finalRule.name}" is now active.`, "success");
  };

  const addRule = async () => {
    const newRule: Rule = {
      id: crypto.randomUUID(),
      name: `New Rule ${config.rules.length + 1}`,
      color: RULE_COLORS[config.rules.length % RULE_COLORS.length],
      enabled: true,
      match_mode: "all",
      conditions: [{ type: "extension", values: [".txt"] }],
      action: {
        type: "move",
        destination_template: "{dest}/{category}",
        rename_template: null,
      },
      conflict_policy: null,
      stop_processing: true,
    };
    const nextRules = [newRule, ...config.rules];
    await onSaveConfig({ ...config, rules: nextRules });
    setSelectedId(newRule.id);
    setDraft(structuredClone(newRule));
    setDirty(false);
  };

  const deleteRule = async (id: string) => {
    const nextRules = config.rules.filter((r) => r.id !== id);
    await onSaveConfig({ ...config, rules: nextRules });
    const nextSel = nextRules[0] ?? null;
    setSelectedId(nextSel?.id ?? null);
    setDraft(nextSel ? structuredClone(nextSel) : null);
    setDirty(false);
    onToast("Rule deleted", undefined, "info");
  };

  const movePriority = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= config.rules.length) return;
    const copy = [...config.rules];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    await onSaveConfig({ ...config, rules: copy });
  };

  const toggleRuleEnabled = async (rule: Rule) => {
    const updated = config.rules.map((r) =>
      r.id === rule.id ? { ...r, enabled: !r.enabled } : r
    );
    await onSaveConfig({ ...config, rules: updated });
    if (draft?.id === rule.id) {
      setDraft({ ...draft, enabled: !rule.enabled });
    }
  };

  const openPresets = async () => {
    const list = await api.getPresets();
    setPresets(list);
    setShowPresets(true);
  };

  const installPreset = async (presetId: string) => {
    try {
      await api.applyPreset(presetId);
      setShowPresets(false);
      onToast("Preset added", "New rules added at the top of the list.", "success");
    } catch (e) {
      onToast("Preset error", String(e), "error");
    }
  };

  const handleExport = async () => {
    const json = await api.exportRulesJson();
    await navigator.clipboard.writeText(json);
    onToast("Rules copied to clipboard", undefined, "success");
  };

  const handleImport = async (replace: boolean) => {
    try {
      await api.importRulesJson(importText, replace);
      setShowImport(false);
      setImportText("");
      onToast("Rules imported", undefined, "success");
    } catch (e) {
      onToast("Invalid JSON", String(e), "error");
    }
  };

  const addCondition = (type: Condition["type"]) => {
    if (!draft) return;
    let cond: Condition;
    switch (type) {
      case "extension":
        cond = { type: "extension", values: [] };
        break;
      case "filename_contains":
        cond = { type: "filename_contains", value: "", case_sensitive: false };
        break;
      case "filename_glob":
        cond = { type: "filename_glob", pattern: "*screenshot*" };
        break;
      case "filename_regex":
        cond = { type: "filename_regex", pattern: "(?i)invoice" };
        break;
      case "file_size":
        cond = { type: "file_size", operator: "gte", bytes: 100 * MB };
        break;
      case "file_age_days":
        cond = { type: "file_age_days", operator: "gte", days: 30 };
        break;
      case "mime_type":
        cond = { type: "mime_type", prefixes: ["image/"] };
        break;
    }
    patchDraft({ conditions: [...draft.conditions, cond] });
  };

  const updateCondition = (idx: number, next: Condition) => {
    if (!draft) return;
    const copy = [...draft.conditions];
    copy[idx] = next;
    patchDraft({ conditions: copy });
  };

  const removeCondition = (idx: number) => {
    if (!draft) return;
    patchDraft({ conditions: draft.conditions.filter((_, i) => i !== idx) });
  };

  const setActionType = (type: RuleAction["type"]) => {
    if (!draft) return;
    const prevDest =
      "destination_template" in draft.action
        ? draft.action.destination_template
        : "{dest}/{category}";
    let next: RuleAction;
    switch (type) {
      case "move":
        next = { type: "move", destination_template: prevDest, rename_template: null };
        break;
      case "copy":
        next = { type: "copy", destination_template: prevDest, rename_template: null };
        break;
      case "extract_zip":
        next = {
          type: "extract_zip",
          destination_template: prevDest,
          create_subfolder: true,
          trash_archive: false,
        };
        break;
      case "trash":
        next = { type: "trash" };
        break;
      case "ignore":
        next = { type: "ignore" };
        break;
    }
    patchDraft({ action: next });
  };

  const appendToken = (token: string) => {
    if (!draft || !("destination_template" in draft.action)) return;
    const curr = draft.action.destination_template;
    const sep = curr.endsWith("/") || curr.endsWith("\\") || curr.length === 0 ? "" : "/";
    patchDraft({
      action: { ...draft.action, destination_template: `${curr}${sep}${token}` },
    });
  };

  const browseDest = async () => {
    if (!draft || !("destination_template" in draft.action)) return;
    const picked = await api.pickFolder("Select Destination Folder");
    if (picked) {
      patchDraft({ action: { ...draft.action, destination_template: picked } });
    }
  };

  return (
    <div className="space-y-5 h-full flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
            Rules
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Evaluated top to bottom. The first matching rule wins.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={openPresets}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium transition cursor-pointer"
          >
            <Package className="w-3.5 h-3.5 text-zinc-400" />
            Presets
          </button>
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-medium transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            Export
          </button>
          <button
            onClick={() => setShowImport(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-medium transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-zinc-400" />
            Import
          </button>
          <button
            onClick={addRule}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-semibold transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Rule
          </button>
        </div>
      </div>

      {/* Conflict Warning */}
      {conflicts.length > 0 && (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">Rule overlap detected</div>
            {conflicts.map((c, idx) => (
              <div key={idx} className="text-amber-300/90">
                <strong>{c.rule_a_name}</strong> shadows <strong>{c.rule_b_name}</strong> for{" "}
                <code className="px-1.5 py-0.5 rounded bg-amber-500/20">
                  {c.overlapping_extensions.join(", ")}
                </code>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 min-h-0">
        {/* Left: Priority List */}
        <div className="lg:col-span-5 border border-zinc-800/80 rounded-lg bg-zinc-900/40 divide-y divide-zinc-800/70 overflow-y-auto max-h-[calc(100vh-210px)]">
          {config.rules.map((rule, idx) => {
            const active = rule.id === selectedId;
            return (
              <div
                key={rule.id}
                onClick={() => selectRule(rule)}
                className={`px-3.5 py-3 transition cursor-pointer ${
                  active ? "bg-sky-500/10" : "hover:bg-zinc-900/80"
                } ${!rule.enabled ? "opacity-50" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] font-mono text-zinc-500 w-5 shrink-0">
                      {idx + 1}.
                    </span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: rule.color }}
                    />
                    <span className="font-medium text-xs text-zinc-100 truncate">
                      {rule.name}
                    </span>
                  </div>
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => movePriority(idx, -1)}
                      disabled={idx === 0}
                      title="Move up"
                      className="p-1 rounded hover:bg-zinc-800 disabled:opacity-25 text-zinc-400 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => movePriority(idx, 1)}
                      disabled={idx === config.rules.length - 1}
                      title="Move down"
                      className="p-1 rounded hover:bg-zinc-800 disabled:opacity-25 text-zinc-400 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => toggleRuleEnabled(rule)}
                      className="accent-sky-500 ml-1 cursor-pointer"
                      title="Enable or disable rule"
                    />
                  </div>
                </div>
                <div className="mt-1.5 ml-7 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-wide text-zinc-400 font-medium">
                    {rule.action.type.replace("_", " ")}
                  </span>
                  <span className="text-zinc-700">·</span>
                  {rule.conditions.slice(0, 2).map((c, i) => (
                    <span
                      key={i}
                      className="text-[11px] text-zinc-500 truncate max-w-[180px]"
                    >
                      {conditionSummary(c)}
                    </span>
                  ))}
                  {rule.conditions.length > 2 && (
                    <span className="text-[11px] text-zinc-500">
                      +{rule.conditions.length - 2}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right: Rule Editor */}
        <div className="lg:col-span-7 rounded-lg bg-zinc-900/50 border border-zinc-800/80 p-5 overflow-y-auto max-h-[calc(100vh-210px)]">
          {!draft ? (
            <div className="h-full flex flex-col items-center justify-center text-zinc-500 gap-2 py-16">
              <Layers className="w-6 h-6 opacity-40" />
              <p className="text-xs">Select a rule or create a new one.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Name & Color */}
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs text-zinc-400 mb-1.5">
                    Rule name
                  </label>
                  <input
                    value={draft.name}
                    onChange={(e) => patchDraft({ name: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">
                    Color
                  </label>
                  <div className="flex items-center gap-1.5">
                    {RULE_COLORS.map((col) => (
                      <button
                        key={col}
                        onClick={() => patchDraft({ color: col })}
                        className={`w-4.5 h-4.5 rounded-full transition cursor-pointer ${
                          draft.color === col
                            ? "ring-2 ring-zinc-100 ring-offset-2 ring-offset-zinc-900"
                            : "opacity-75 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Conditions Section */}
              <div className="space-y-3 pt-4 border-t border-zinc-800/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      Conditions
                    </span>
                    <select
                      value={draft.match_mode}
                      onChange={(e) =>
                        patchDraft({ match_mode: e.target.value as MatchMode })
                      }
                      className="bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-300 focus:outline-none"
                    >
                      <option value="all">Match ALL</option>
                      <option value="any">Match ANY</option>
                      <option value="none">Match NONE</option>
                    </select>
                  </div>

                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        addCondition(e.target.value as Condition["type"]);
                        e.target.value = "";
                      }
                    }}
                    className="bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1 text-xs font-medium text-sky-300 cursor-pointer focus:outline-none"
                  >
                    <option value="" disabled>
                      + Add condition...
                    </option>
                    <option value="extension">File extension(s)</option>
                    <option value="filename_glob">Filename glob (*pattern*)</option>
                    <option value="filename_contains">Filename contains</option>
                    <option value="filename_regex">Filename regex</option>
                    <option value="mime_type">Detected file type (MIME)</option>
                    <option value="file_size">File size</option>
                    <option value="file_age_days">File age (days)</option>
                  </select>
                </div>

                <div className="space-y-2">
                  {draft.conditions.map((cond, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg bg-zinc-950/70 border border-zinc-800 flex items-center gap-3"
                    >
                      <div className="flex-1 space-y-1.5">
                        {cond.type === "extension" && (
                          <>
                            <div className="text-[11px] font-medium text-zinc-400">
                              Extensions (space or comma separated)
                            </div>
                            <input
                              value={cond.values.join(" ")}
                              placeholder=".stl .3mf .obj .stp"
                              onChange={(e) =>
                                updateCondition(idx, {
                                  type: "extension",
                                  values: e.target.value.split(/[\s,]+/),
                                })
                              }
                              className="w-full bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
                            />
                          </>
                        )}

                        {cond.type === "filename_contains" && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-zinc-400 shrink-0">
                              Contains
                            </span>
                            <input
                              value={cond.value}
                              placeholder="invoice"
                              onChange={(e) =>
                                updateCondition(idx, {
                                  ...cond,
                                  value: e.target.value,
                                })
                              }
                              className="flex-1 bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1 text-xs text-zinc-200 focus:outline-none"
                            />
                            <label className="text-[11px] text-zinc-400 inline-flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={cond.case_sensitive}
                                onChange={(e) =>
                                  updateCondition(idx, {
                                    ...cond,
                                    case_sensitive: e.target.checked,
                                  })
                                }
                              />
                              Aa
                            </label>
                          </div>
                        )}

                        {cond.type === "filename_glob" && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-zinc-400 shrink-0">
                              Glob
                            </span>
                            <input
                              value={cond.pattern}
                              placeholder="*screenshot*.png"
                              onChange={(e) =>
                                updateCondition(idx, {
                                  type: "filename_glob",
                                  pattern: e.target.value,
                                })
                              }
                              className="flex-1 bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1 text-xs font-mono text-zinc-200 focus:outline-none"
                            />
                          </div>
                        )}

                        {cond.type === "filename_regex" && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-zinc-400 shrink-0">
                              Regex
                            </span>
                            <input
                              value={cond.pattern}
                              placeholder="(?i)(invoice|receipt)"
                              onChange={(e) =>
                                updateCondition(idx, {
                                  type: "filename_regex",
                                  pattern: e.target.value,
                                })
                              }
                              className="flex-1 bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1 text-xs font-mono text-zinc-200 focus:outline-none"
                            />
                          </div>
                        )}

                        {cond.type === "mime_type" && (
                          <>
                            <div className="text-[11px] text-zinc-400">
                              MIME prefixes (comma separated, e.g. image/, application/pdf)
                            </div>
                            <input
                              value={cond.prefixes.join(", ")}
                              onChange={(e) =>
                                updateCondition(idx, {
                                  type: "mime_type",
                                  prefixes: e.target.value
                                    .split(",")
                                    .map((s) => s.trim()),
                                })
                              }
                              className="w-full bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1 text-xs font-mono text-zinc-200 focus:outline-none"
                            />
                          </>
                        )}

                        {cond.type === "file_size" && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-zinc-400">Size</span>
                            <select
                              value={cond.operator}
                              onChange={(e) =>
                                updateCondition(idx, {
                                  ...cond,
                                  operator: e.target.value as CompareOp,
                                })
                              }
                              className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-200"
                            >
                              <option value="gt">&gt;</option>
                              <option value="gte">&gt;=</option>
                              <option value="lt">&lt;</option>
                              <option value="lte">&lt;=</option>
                            </select>
                            <input
                              type="number"
                              min={0}
                              value={Math.round(cond.bytes / MB)}
                              onChange={(e) =>
                                updateCondition(idx, {
                                  ...cond,
                                  bytes: Math.max(0, Number(e.target.value)) * MB,
                                })
                              }
                              className="w-24 bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1 text-xs text-zinc-200"
                            />
                            <span className="text-xs text-zinc-400">MB</span>
                          </div>
                        )}

                        {cond.type === "file_age_days" && (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-zinc-400">Modified age</span>
                            <select
                              value={cond.operator}
                              onChange={(e) =>
                                updateCondition(idx, {
                                  ...cond,
                                  operator: e.target.value as CompareOp,
                                })
                              }
                              className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-200"
                            >
                              <option value="gt">&gt;</option>
                              <option value="gte">&gt;=</option>
                              <option value="lt">&lt;</option>
                              <option value="lte">&lt;=</option>
                            </select>
                            <input
                              type="number"
                              min={0}
                              value={cond.days}
                              onChange={(e) =>
                                updateCondition(idx, {
                                  ...cond,
                                  days: Math.max(0, Number(e.target.value)),
                                })
                              }
                              className="w-24 bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1 text-xs text-zinc-200"
                            />
                            <span className="text-xs text-zinc-400">days</span>
                          </div>
                        )}
                      </div>

                      <button
                        onClick={() => removeCondition(idx)}
                        className="p-1.5 rounded-md hover:bg-rose-500/15 text-zinc-500 hover:text-rose-300 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Section */}
              <div className="space-y-3 pt-4 border-t border-zinc-800/80">
                <div className="text-xs font-semibold text-zinc-200">Action</div>

                <div className="grid grid-cols-5 gap-1.5">
                  {(
                    [
                      ["move", "Move"],
                      ["copy", "Copy"],
                      ["extract_zip", "Extract ZIP"],
                      ["trash", "Recycle Bin"],
                      ["ignore", "Ignore"],
                    ] as const
                  ).map(([type, label]) => (
                    <button
                      key={type}
                      onClick={() => setActionType(type)}
                      className={`py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                        draft.action.type === type
                          ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                          : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {"destination_template" in draft.action && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1.5">
                        Destination path template
                      </label>
                      <div className="flex gap-2">
                        <input
                          value={draft.action.destination_template}
                          onChange={(e) =>
                            patchDraft({
                              action: {
                                ...draft.action,
                                destination_template: e.target.value,
                              } as RuleAction,
                            })
                          }
                          placeholder="{dest}/{category}/{year}/{month}"
                          className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
                        />
                        <button
                          onClick={browseDest}
                          className="px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Browse
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {TEMPLATE_TOKENS.map((t) => (
                          <button
                            key={t.token}
                            title={t.desc}
                            onClick={() => appendToken(t.token)}
                            className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-mono text-zinc-300 hover:text-sky-300 transition cursor-pointer"
                          >
                            {t.token}
                          </button>
                        ))}
                      </div>
                    </div>

                    {(draft.action.type === "move" || draft.action.type === "copy") && (
                      <div>
                        <label className="block text-xs text-zinc-400 mb-1.5">
                          Rename template (optional)
                        </label>
                        <input
                          value={draft.action.rename_template ?? ""}
                          placeholder="e.g. {date}_{clean_stem}"
                          onChange={(e) =>
                            patchDraft({
                              action: {
                                ...draft.action,
                                rename_template: e.target.value || null,
                              } as RuleAction,
                            })
                          }
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                    )}

                    {draft.action.type === "extract_zip" && (
                      <div className="flex flex-wrap gap-5 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.action.create_subfolder}
                            onChange={(e) =>
                              patchDraft({
                                action: {
                                  ...(draft.action as Extract<
                                    RuleAction,
                                    { type: "extract_zip" }
                                  >),
                                  create_subfolder: e.target.checked,
                                },
                              })
                            }
                            className="accent-sky-500"
                          />
                          Extract into subfolder named after archive
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.action.trash_archive}
                            onChange={(e) =>
                              patchDraft({
                                action: {
                                  ...(draft.action as Extract<
                                    RuleAction,
                                    { type: "extract_zip" }
                                  >),
                                  trash_archive: e.target.checked,
                                },
                              })
                            }
                            className="accent-sky-500"
                          />
                          Move original .zip to Recycle Bin after extract
                        </label>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-2">
                  <label className="block text-xs text-zinc-400 mb-1.5">
                    Conflict policy override
                  </label>
                  <select
                    value={draft.conflict_policy ?? "__default__"}
                    onChange={(e) =>
                      patchDraft({
                        conflict_policy:
                          e.target.value === "__default__"
                            ? null
                            : (e.target.value as ConflictPolicy),
                      })
                    }
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-sky-500"
                  >
                    <option value="__default__">
                      Default ({CONFLICT_POLICY_LABELS[config.default_conflict_policy].label})
                    </option>
                    {(Object.keys(CONFLICT_POLICY_LABELS) as ConflictPolicy[]).map((k) => (
                      <option key={k} value={k}>
                        {CONFLICT_POLICY_LABELS[k].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="pt-4 border-t border-zinc-800/80 flex items-center justify-between">
                <button
                  onClick={() => deleteRule(draft.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-xs font-medium transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Rule
                </button>
                <button
                  onClick={saveDraft}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    dirty
                      ? "bg-sky-500 hover:bg-sky-400 text-zinc-950"
                      : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  {dirty ? "Save Changes" : "Saved"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Presets Modal */}
      {showPresets && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-xl bg-zinc-900 border border-zinc-800 p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-zinc-100">Rule Presets</h3>
                <p className="text-xs text-zinc-400">
                  Add a starter rule pack to the top of your rule list.
                </p>
              </div>
              <button
                onClick={() => setShowPresets(false)}
                className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="divide-y divide-zinc-800 border-y border-zinc-800 max-h-96 overflow-y-auto">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="py-3.5 flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-xs font-semibold text-zinc-100">{p.name}</div>
                    <div className="text-xs text-zinc-400 mt-0.5">{p.description}</div>
                    <div className="text-[11px] text-zinc-500 mt-1">
                      Rules: {p.rules.map((r) => r.name).join(", ")}
                    </div>
                  </div>
                  <button
                    onClick={() => installPreset(p.id)}
                    className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold text-xs shrink-0 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-zinc-900 border border-zinc-800 p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-zinc-100">Import Rules JSON</h3>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              rows={8}
              placeholder="Paste exported rules JSON array here..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowImport(false)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleImport(false)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-medium cursor-pointer"
              >
                Append
              </button>
              <button
                onClick={() => handleImport(true)}
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                Replace All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
