<div align="center">

<img src="public/logo.png" alt="File Sorter Pro logo" width="92" height="92" />

# File Sorter Pro

**Automatic, rule-driven file organization for Windows — built with a native Rust engine, BLAKE3 deduplication, dry-run previews, and instant batch undo.**

[![Release](https://img.shields.io/github/v/release/SulkBash/File-Sorter-Pro?style=flat-square&color=0ea5e9&label=release)](https://github.com/SulkBash/File-Sorter-Pro/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-2b3b55?style=flat-square)](#download--install)
[![Stack](https://img.shields.io/badge/built%20with-Tauri%20v2%20%C2%B7%20Rust%20%C2%B7%20React-2a7b88?style=flat-square)](#architecture--safety)
[![CI](https://img.shields.io/github/actions/workflow/status/SulkBash/File-Sorter-Pro/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/SulkBash/File-Sorter-Pro/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-4c6280?style=flat-square)](LICENSE)

[Why File Sorter Pro](#why-file-sorter-pro) · [Interface Tour](#interface-tour) · [Download](#download--install) · [Rule Engine & Templates](#rule-engine--templates) · [Architecture](#architecture--safety) · [Build from Source](#build-from-source)

<br />

<img src="docs/screenshots/dashboard.png" alt="File Sorter Pro Dashboard showing live folder monitoring, 7-day sorting activity, top rules, and recent file operations" width="880" />

</div>

---

## Why File Sorter Pro?

Downloads, Desktop, and Screenshots folders turn into chaos fast. **File Sorter Pro** runs quietly in your Windows system tray and keeps them effortlessly organized — without ever touching an active download or leaving you unable to undo a move.

- **Multi-Folder Live Watching** — Monitor `Downloads`, `Desktop`, `Screenshots`, and custom dropboxes simultaneously using native Windows filesystem events (`notify`). Assign all rules or specific rule subsets per folder.
- **Browser-Safe Download Stability Gate** — Handles both `Create` and `Rename/Move` events (catching Chrome, Edge, and Firefox `.crdownload` / `.part` → final file renames) and waits for file sizes to stabilize and exclusive write locks to clear before moving a single byte.
- **Composable Rule Studio** — Combine **Extensions**, **Globs**, **Regex**, **Contains**, **File Size**, **Modified Age**, and **Magic-Byte MIME** inspection (`infer`) with `ALL` / `ANY` / `NONE` logic, priority ordering, automatic overlap conflict detection, JSON import/export, and 1-click starter presets.
- **Dynamic Path & Rename Templates** — Route files automatically into `{dest}/Finance/{year}/{month}` or `{dest}/Modeling/{ext_upper}`, and normalize messy filenames with `{date}_{clean_stem}`.
- **BLAKE3 Deduplication & Conflict Policies** — Compare colliding files by full cryptographic content hash (`BLAKE3`) to skip or recycle exact duplicates, keep the newest copy, or auto-rename safely.
- **Interactive Dry-Run & Rule Tester** — Preview every pending move with per-file checkboxes before touching disk, or trace any single file step-by-step through every rule condition.
- **Persistent SQLite History & Safe Batch Undo** — Every operation is recorded in `%APPDATA%\FileSorterPro\history.db`. Restore single files or entire batches even after reboots — protected by a **15-second Undo Cooldown Guard** so the watcher never re-sorts restored files.
- **Native Windows Experience** — Tiny **~2.6 MB** NSIS installer, Windows 11 **Mica** backdrop, Dark / Light / System themes, single-instance focusing, System Tray quick actions (*Sort Now*, *Pause 15m*, *Start/Stop*), Windows startup autolaunch (`--minimized`), and desktop notifications.

---

## Interface Tour

<table>
  <tr>
    <td width="50%" valign="top">
      <h3 align="center">Composable Rule Studio</h3>
      <p align="center">
        <img src="docs/screenshots/rules.png" alt="Rule Studio with priority list, condition builder, action selector, and path template tokens" width="100%" />
      </p>
      <p>
        Build priority-ordered rules with <code>ALL</code> / <code>ANY</code> / <code>NONE</code> condition groups, magic-byte MIME checks, regex matching, clickable template tokens, conflict warnings, and one-click presets.
      </p>
    </td>
    <td width="50%" valign="top">
      <h3 align="center">Dry-Run Preview & Rule Tester</h3>
      <p align="center">
        <img src="docs/screenshots/dry-run.png" alt="Dry-Run Preview showing pending moves, ZIP extraction, and BLAKE3 duplicate detection" width="100%" />
      </p>
      <p>
        See every destination path, detected MIME type, ZIP extraction target, and exact <strong>BLAKE3</strong> duplicate before anything moves — toggle individual files on or off, or inspect a single file in the Rule Tester.
      </p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3 align="center">Persistent History & Batch Undo</h3>
      <p align="center">
        <img src="docs/screenshots/history.png" alt="Searchable SQLite History and Undo view with per-file restore and batch undo" width="100%" />
      </p>
      <p>
        Filter past operations by filename, rule, or status. Jump straight to any file in Explorer, restore a single file, or roll back an entire batch safely across restarts.
      </p>
    </td>
    <td width="50%" valign="top">
      <h3 align="center">Multi-Folder Watchers</h3>
      <p align="center">
        <img src="docs/screenshots/folders.png" alt="Watched Folders view managing Downloads, Desktop Inbox, and Screenshots with per-folder ignore globs and scoped rules" width="100%" />
      </p>
      <p>
        Watch as many directories as you like with optional recursion, startup scans, per-folder ignore globs (like <code>*.lnk</code>), and rule scoping.
      </p>
    </td>
  </tr>
</table>

---

## Download & Install

### Windows 10 & 11 (64-bit)

1. Download the latest **`File Sorter Pro_*_x64-setup.exe`** from [**GitHub Releases**](https://github.com/SulkBash/File-Sorter-Pro/releases/latest) (~2.6 MB).
2. Run the installer to set up File Sorter Pro with Start Menu integration, native Windows notifications, and clean uninstall support.
3. Launch **File Sorter Pro** from the Start Menu.

> **Windows SmartScreen note:** Because this is an independent open-source release without a paid code-signing certificate, Windows SmartScreen may show *"Windows protected your PC"* on first run. Click **More info → Run anyway** to install, or [build from source](#build-from-source) below.

> **Upgrading from v1 (Python):** On first launch, File Sorter Pro automatically detects legacy v1 `config.json` files (including custom category folders) and migrates them cleanly into v2 Rules. You can also import an older `config.json` anytime from **Settings**.

---

## Rule Engine & Templates

### Supported Conditions, Actions & Conflict Policies

| Category | Options |
| :--- | :--- |
| **Conditions** | File extensions · Filename contains · Filename glob (`*screenshot*`) · Regular expression · File size (`>`, `>=`, `<`, `<=`) · File modified age (days) · Magic-byte MIME type (`image/`, `application/pdf`, etc.) |
| **Actions** | **Move** (with optional rename) · **Copy** (with optional rename) · **Extract ZIP** (optional subfolder + send archive to Recycle Bin) · **Send to Recycle Bin** · **Ignore** |
| **Conflict Policies** | Auto-rename (`file (1).ext`) · Skip exact BLAKE3 duplicate else rename · Recycle exact BLAKE3 duplicate else rename · Keep newest · Overwrite · Skip |
| **Built-in Presets** | **3D Printing & CAD** · **Date-Organized Photos & Screenshots** · **Developer & Archives** · **Invoices & Financial PDFs** |

### Dynamic Path & Rename Tokens

Use tokens in any destination or rename template (path traversal via `..` is strictly blocked):

| Token | Example Output | Description |
| :--- | :--- | :--- |
| `{dest}` | `C:\Users\Alex\Organized` | Configured base destination folder |
| `{category}` | `Invoices & Receipts` | Matched rule name (sanitized for Windows) |
| `{year}` / `{month}` / `{day}` | `2026` / `12` / `18` | File modified timestamp components |
| `{month_name}` / `{date}` | `Dec` / `2026-12-18` | Short month name or ISO date |
| `{ext}` / `{ext_upper}` | `stl` / `STL` | Lowercase or uppercase extension without dot |
| `{stem}` / `{clean_stem}` | `Cat Bowl Deep` / `Cat_Bowl_Deep` | Original or whitespace-normalized filename stem |
| `{filename}` | `Cat Bowl Deep.stl` | Full original filename |
| `{source_folder}` | `Downloads` | Name of the watched folder that caught the file |

---

## Architecture & Safety

All file watching, rule evaluation, hashing, archive extraction, and database persistence run in **native Rust** inside a Tauri v2 backend; the React + Tailwind frontend is strictly the UI layer communicating over Tauri IPC.

```mermaid
flowchart LR
    A["Windows Folder Events (notify)"] --> B["Debounce & Browser Stability Gate"]
    B --> C["Rule Engine + Magic-Byte MIME (infer)"]
    C --> D["BLAKE3 Dedup & Safe Executor"]
    D --> E["Move / Copy / Extract ZIP / Recycle Bin"]
    D --> F["SQLite History (%APPDATA%)"]
    F -. "1-Click / Batch Undo + 15s Cooldown Guard" .-> A
```

- **Zero corrupted downloads:** Ignores browser temp patterns (`*.crdownload`, `*.part`, `*.tmp`, `*.opdownload`, `~$*`, etc.) and verifies both file-size stability and exclusive write access before processing.
- **Cross-drive & Zip-Slip safe:** Moves across different drives fall back seamlessly to copy-then-delete; ZIP extraction validates every entry path against directory traversal before writing.
- **Atomic configuration:** Settings and rules are written to a temporary file and atomically renamed to `%APPDATA%\FileSorterPro\config.json` so power loss or crashes never truncate your config.
- **100% local & private:** No telemetry, no cloud sync, no network requests. Everything stays on your machine.

---

## Build from Source

### Prerequisites

- **Windows 10 or 11** (WebView2 Runtime is built into Windows 11 and modern Windows 10)
- **Node.js 22+**
- **Rust (stable)** with MSVC build tools (`rustup`)

### Commands

```powershell
# Install frontend dependencies
npm ci

# Run in development mode with hot-reload
npm run tauri dev

# Run Rust unit & integration tests
cd src-tauri
cargo test

# Run Clippy lints (matches CI)
cargo clippy --all-targets -- -D warnings

# Build Windows NSIS installer (.exe)
cd ..
npm run tauri build
```

Built installers are output to `src-tauri/target/release/bundle/nsis/`.

---

## License

Licensed under the [**MIT License**](LICENSE).
