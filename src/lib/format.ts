import type { ConflictPolicy } from "../types";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 10 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function shortPath(path: string, maxLen = 52): string {
  if (!path || path.length <= maxLen) return path;
  const parts = path.split(/[\\/]/);
  if (parts.length <= 2) return `…${path.slice(-(maxLen - 1))}`;
  const tail = parts.slice(-2).join("\\");
  if (tail.length + 4 >= maxLen) {
    return `…\\${parts[parts.length - 1]}`;
  }
  return `${parts[0]}\\…\\${tail}`;
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = parseInt(parts[1], 10) - 1;
  return `${months[m] ?? parts[1]} ${parseInt(parts[2], 10)}`;
}

export const CONFLICT_POLICY_LABELS: Record<
  ConflictPolicy,
  { label: string; description: string }
> = {
  skip_duplicate_else_rename: {
    label: "Skip exact duplicates, rename others",
    description: "Skips files with identical content; renames different files as name (2).ext.",
  },
  trash_duplicate_else_rename: {
    label: "Recycle exact duplicates, rename others",
    description: "Moves files with identical content to the Recycle Bin; renames different files.",
  },
  rename: {
    label: "Always auto-rename",
    description: "Appends (2), (3), etc. whenever a file with the same name already exists.",
  },
  keep_newest: {
    label: "Keep newest",
    description: "Overwrites destination only if the incoming file has a newer modification timestamp.",
  },
  overwrite: {
    label: "Overwrite existing",
    description: "Replaces the destination file unconditionally.",
  },
  skip: {
    label: "Always skip existing",
    description: "Leaves the source file untouched if any file with the same name exists.",
  },
};

export const RULE_COLORS = [
  "#38bdf8",
  "#3b82f6",
  "#6366f1",
  "#8b5cf6",
  "#ec4899",
  "#f43f5e",
  "#f59e0b",
  "#eab308",
  "#10b981",
  "#14b8a6",
  "#06b6d4",
  "#84cc16",
];

export const TEMPLATE_TOKENS = [
  { token: "{dest}", desc: "Base destination folder" },
  { token: "{category}", desc: "Rule name" },
  { token: "{year}", desc: "Modified year (2026)" },
  { token: "{month}", desc: "Modified month (01-12)" },
  { token: "{month_name}", desc: "Month abbreviation (Dec)" },
  { token: "{day}", desc: "Day of month (01-31)" },
  { token: "{date}", desc: "YYYY-MM-DD" },
  { token: "{ext}", desc: "Extension lowercase (stl)" },
  { token: "{ext_upper}", desc: "Extension uppercase (STL)" },
  { token: "{stem}", desc: "Original filename without ext" },
  { token: "{clean_stem}", desc: "Sanitized clean stem" },
  { token: "{source_folder}", desc: "Watched folder name" },
];
