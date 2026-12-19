use crate::db::HistoryDb;
use crate::models::{
    AppConfig, ConflictPolicy, ExecutionSummary, HistoryOperation, PlannedAction, Rule, RuleAction,
    RuleTestResult, UndoSummary, WatchedFolder,
};
use crate::rules::{evaluate_rules, inspect_file, matching_ignore_pattern};
use crate::templates::{render_destination_dir, render_filename};
use chrono::{Local, Utc};
use std::fs::{File, OpenOptions};
use std::io::{BufReader, Read};
#[cfg(windows)]
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use uuid::Uuid;

/// Returns `true` if another process currently holds ANY open handle to `path`
/// (even with `FILE_SHARE_READ | FILE_SHARE_WRITE`), preventing mid-download moves.
pub fn is_file_locked_by_other_process(path: &Path) -> bool {
    #[cfg(windows)]
    {
        match OpenOptions::new().read(true).share_mode(0).open(path) {
            Ok(_) => false,
            Err(e) => matches!(e.raw_os_error(), Some(32) | Some(33)),
        }
    }
    #[cfg(not(windows))]
    {
        OpenOptions::new().read(true).write(true).open(path).is_err()
    }
}

/// Compute a fast BLAKE3 cryptographic hash of a file (streamed in 64 KB chunks).
pub fn blake3_file_hash(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("Failed hashing '{}': {}", path.display(), e))?;
    let mut reader = BufReader::with_capacity(65536, file);
    let mut hasher = blake3::Hasher::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().to_hex().to_string())
}

/// Fast equality check: size first, then BLAKE3 full content hash.
pub fn files_are_identical(a: &Path, b: &Path) -> Result<bool, String> {
    let ma = std::fs::metadata(a).map_err(|e| e.to_string())?;
    let mb = std::fs::metadata(b).map_err(|e| e.to_string())?;
    if ma.len() != mb.len() {
        return Ok(false);
    }
    let ha = blake3_file_hash(a)?;
    let hb = blake3_file_hash(b)?;
    Ok(ha == hb)
}

fn normalized_path_eq(a: &Path, b: &Path) -> bool {
    let ca = std::fs::canonicalize(a).unwrap_or_else(|_| a.to_path_buf());
    let cb = std::fs::canonicalize(b).unwrap_or_else(|_| b.to_path_buf());
    #[cfg(windows)]
    {
        ca.to_string_lossy().to_lowercase() == cb.to_string_lossy().to_lowercase()
    }
    #[cfg(not(windows))]
    {
        ca == cb
    }
}

fn next_unique_path(dir: &Path, file_name: &str) -> PathBuf {
    let p = dir.join(file_name);
    if !p.exists() {
        return p;
    }
    let path_obj = Path::new(file_name);
    let stem = path_obj
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.to_string());
    let ext = path_obj
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();

    let mut counter = 2usize;
    loop {
        let candidate = dir.join(format!("{} ({}){}", stem, counter, ext));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

fn combined_ignores(config: &AppConfig, folder: Option<&WatchedFolder>) -> Vec<String> {
    let mut pats = config.global_ignore_patterns.clone();
    if let Some(f) = folder {
        pats.extend(f.ignore_patterns.iter().cloned());
    }
    pats
}

/// Evaluate a single file against all rules and produce a full diagnostic trace (Rule Tester).
pub fn test_file_against_rules(
    file_path: &Path,
    config: &AppConfig,
    folder: Option<&WatchedFolder>,
) -> Result<RuleTestResult, String> {
    let source_name = folder
        .map(|f| f.name.as_str())
        .or_else(|| {
            file_path
                .parent()
                .and_then(|p| p.file_name())
                .map(|s| s.to_str().unwrap_or("Folder"))
        })
        .unwrap_or("Folder");

    let snapshot = inspect_file(file_path, source_name)?;
    let ignores = combined_ignores(config, folder);
    if let Some(pat) = matching_ignore_pattern(&snapshot.file_name, &ignores) {
        return Ok(RuleTestResult {
            file: snapshot,
            ignored_by_pattern: Some(pat),
            matched_plan: None,
            traces: vec![],
        });
    }

    let now_ts = Utc::now().timestamp();
    let allowed_ids = folder.and_then(|f| f.rule_ids.as_deref());
    let (winner, traces) = evaluate_rules(&config.rules, allowed_ids, &snapshot, now_ts);

    let matched_plan = match winner {
        Some(rule) => Some(build_plan_for_rule(
            file_path,
            &snapshot,
            rule,
            config,
            folder.map(|f| f.id.as_str()).unwrap_or("manual"),
            source_name,
        )?),
        None => None,
    };

    Ok(RuleTestResult {
        file: snapshot,
        ignored_by_pattern: None,
        matched_plan,
        traces,
    })
}

fn build_plan_for_rule(
    file_path: &Path,
    snapshot: &crate::models::FileSnapshot,
    rule: &Rule,
    config: &AppConfig,
    folder_id: &str,
    folder_name: &str,
) -> Result<PlannedAction, String> {
    let policy = rule
        .conflict_policy
        .as_ref()
        .unwrap_or(&config.default_conflict_policy);

    let (action_kind, destination_path, conflict_note, is_exact_duplicate, will_skip) =
        match &rule.action {
            RuleAction::Move {
                destination_template,
                rename_template,
            }
            | RuleAction::Copy {
                destination_template,
                rename_template,
            } => {
                let kind = if matches!(rule.action, RuleAction::Move { .. }) {
                    "move"
                } else {
                    "copy"
                };
                let dest_dir = render_destination_dir(
                    destination_template,
                    snapshot,
                    &config.destination_base,
                    &rule.name,
                )?;
                let target_name = render_filename(
                    rename_template.as_deref(),
                    snapshot,
                    &config.destination_base,
                    &rule.name,
                );
                let ideal_dest = dest_dir.join(&target_name);

                // Safety: prevent moving onto self
                if normalized_path_eq(file_path, &ideal_dest) {
                    (
                        kind.to_string(),
                        Some(ideal_dest.to_string_lossy().to_string()),
                        Some("Source and destination are identical (skipped)".to_string()),
                        false,
                        true,
                    )
                } else if ideal_dest.exists() {
                    let identical = files_are_identical(file_path, &ideal_dest).unwrap_or(false);
                    match policy {
                        ConflictPolicy::Rename => {
                            let unique = next_unique_path(&dest_dir, &target_name);
                            (
                                kind.to_string(),
                                Some(unique.to_string_lossy().to_string()),
                                Some("Name conflict -> auto-renamed".to_string()),
                                identical,
                                false,
                            )
                        }
                        ConflictPolicy::SkipDuplicateElseRename => {
                            if identical {
                                (
                                    kind.to_string(),
                                    Some(ideal_dest.to_string_lossy().to_string()),
                                    Some("Identical file already exists -> will skip".to_string()),
                                    true,
                                    true,
                                )
                            } else {
                                let unique = next_unique_path(&dest_dir, &target_name);
                                (
                                    kind.to_string(),
                                    Some(unique.to_string_lossy().to_string()),
                                    Some("Different content, same name -> auto-renamed".to_string()),
                                    false,
                                    false,
                                )
                            }
                        }
                        ConflictPolicy::TrashDuplicateElseRename => {
                            if identical {
                                (
                                    "trash_duplicate".to_string(),
                                    Some(ideal_dest.to_string_lossy().to_string()),
                                    Some(
                                        "Identical file already exists -> move duplicate to Recycle Bin"
                                            .to_string(),
                                    ),
                                    true,
                                    false,
                                )
                            } else {
                                let unique = next_unique_path(&dest_dir, &target_name);
                                (
                                    kind.to_string(),
                                    Some(unique.to_string_lossy().to_string()),
                                    Some("Different content, same name -> auto-renamed".to_string()),
                                    false,
                                    false,
                                )
                            }
                        }
                        ConflictPolicy::KeepNewest => {
                            let src_mtime = std::fs::metadata(file_path)
                                .and_then(|m| m.modified())
                                .ok();
                            let dst_mtime = std::fs::metadata(&ideal_dest)
                                .and_then(|m| m.modified())
                                .ok();
                            if src_mtime > dst_mtime {
                                (
                                    kind.to_string(),
                                    Some(ideal_dest.to_string_lossy().to_string()),
                                    Some("Source is newer -> will replace existing".to_string()),
                                    identical,
                                    false,
                                )
                            } else {
                                (
                                    kind.to_string(),
                                    Some(ideal_dest.to_string_lossy().to_string()),
                                    Some("Destination is newer or equal -> will skip".to_string()),
                                    identical,
                                    true,
                                )
                            }
                        }
                        ConflictPolicy::Overwrite => (
                            kind.to_string(),
                            Some(ideal_dest.to_string_lossy().to_string()),
                            Some("Will overwrite existing file".to_string()),
                            identical,
                            false,
                        ),
                        ConflictPolicy::Skip => (
                            kind.to_string(),
                            Some(ideal_dest.to_string_lossy().to_string()),
                            Some("File exists -> will skip".to_string()),
                            identical,
                            true,
                        ),
                    }
                } else {
                    (
                        kind.to_string(),
                        Some(ideal_dest.to_string_lossy().to_string()),
                        None,
                        false,
                        false,
                    )
                }
            }
            RuleAction::ExtractZip {
                destination_template,
                create_subfolder,
                ..
            } => {
                let mut dest_dir = render_destination_dir(
                    destination_template,
                    snapshot,
                    &config.destination_base,
                    &rule.name,
                )?;
                if *create_subfolder {
                    dest_dir = dest_dir.join(&snapshot.stem);
                }
                (
                    "extract_zip".to_string(),
                    Some(dest_dir.to_string_lossy().to_string()),
                    None,
                    false,
                    false,
                )
            }
            RuleAction::Trash => (
                "trash".to_string(),
                None,
                Some("Will move to Windows Recycle Bin".to_string()),
                false,
                false,
            ),
            RuleAction::Ignore => (
                "ignore".to_string(),
                None,
                Some("Ignored by rule".to_string()),
                false,
                true,
            ),
        };

    Ok(PlannedAction {
        id: Uuid::new_v4().to_string(),
        source_path: snapshot.path.clone(),
        file_name: snapshot.file_name.clone(),
        file_size: snapshot.size_bytes,
        watched_folder_id: folder_id.to_string(),
        watched_folder_name: folder_name.to_string(),
        rule_id: rule.id.clone(),
        rule_name: rule.name.clone(),
        rule_color: rule.color.clone(),
        action_kind,
        destination_path,
        conflict_note,
        is_exact_duplicate,
        will_skip,
        detected_mime: snapshot.detected_mime.clone(),
    })
}

fn collect_files(dir: &Path, recursive: bool, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            out.push(path);
        } else if recursive && path.is_dir() {
            collect_files(&path, true, out);
        }
    }
}

/// Generate a complete Dry-Run plan across all enabled watched folders (or one specific folder).
pub fn plan_folders(
    config: &AppConfig,
    only_folder_id: Option<&str>,
) -> Vec<PlannedAction> {
    let mut plans = Vec::new();
    for folder in &config.watched_folders {
        if !folder.enabled {
            continue;
        }
        if let Some(target_id) = only_folder_id {
            if folder.id != target_id {
                continue;
            }
        }
        let dir = Path::new(&folder.path);
        if !dir.is_dir() {
            continue;
        }
        let mut files = Vec::new();
        collect_files(dir, folder.recursive, &mut files);
        for fpath in files {
            if let Ok(res) = test_file_against_rules(&fpath, config, Some(folder)) {
                if let Some(mut plan) = res.matched_plan {
                    if !plan.will_skip && is_file_locked_by_other_process(&fpath) {
                        plan.will_skip = true;
                        plan.conflict_note = Some(
                            "In use by another program (active download/write) -> skipped"
                                .to_string(),
                        );
                    }
                    plans.push(plan);
                }
            }
        }
    }
    plans
}

/// Safe cross-drive move: tries atomic rename first, falls back to copy + size verify + remove.
fn safe_move_file(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating folder '{}': {}", parent.display(), e))?;
    }
    if std::fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    // Cross-volume fallback
    let src_len = std::fs::metadata(src)
        .map_err(|e| format!("Source unreadable: {}", e))?
        .len();
    let copied = std::fs::copy(src, dst)
        .map_err(|e| format!("Failed copying across drives: {}", e))?;
    if copied != src_len {
        let _ = std::fs::remove_file(dst);
        return Err("Cross-drive copy size mismatch; aborted safely".to_string());
    }
    std::fs::remove_file(src).map_err(|e| format!("Copied file but failed removing source: {}", e))
}

/// Safe ZIP extraction with Zip-Slip path-traversal protection.
fn safe_extract_zip(archive_path: &Path, dest_dir: &Path) -> Result<usize, String> {
    std::fs::create_dir_all(dest_dir)
        .map_err(|e| format!("Failed creating extract directory: {}", e))?;
    let file = File::open(archive_path).map_err(|e| format!("Failed opening archive: {}", e))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Invalid ZIP archive: {}", e))?;
    let mut count = 0usize;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        // `enclosed_name` guarantees no `..` Zip-Slip traversal
        let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = dest_dir.join(rel_path);
        if entry.is_dir() {
            std::fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out_file = File::create(&out_path).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;
            count += 1;
        }
    }
    Ok(count)
}

/// Execute a list of `PlannedAction`s, persisting every outcome to the SQLite journal.
pub fn execute_plans(
    plans: &[PlannedAction],
    config: &AppConfig,
    db: &HistoryDb,
    trigger: &str,
) -> ExecutionSummary {
    let batch_id = Uuid::new_v4().to_string();
    let now_str = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    let mut succeeded = 0usize;
    let mut skipped = 0usize;
    let mut failed = 0usize;
    let mut total_bytes = 0u64;
    let mut ops = Vec::with_capacity(plans.len());

    let _ = db.record_batch(&batch_id, &now_str, trigger, 0, 0);

    for plan in plans {
        let src = Path::new(&plan.source_path);
        let ts = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

        if !src.exists() {
            failed += 1;
            let op = HistoryOperation {
                id: Uuid::new_v4().to_string(),
                batch_id: batch_id.clone(),
                timestamp: ts,
                rule_id: plan.rule_id.clone(),
                rule_name: plan.rule_name.clone(),
                rule_color: plan.rule_color.clone(),
                action: plan.action_kind.clone(),
                source_path: plan.source_path.clone(),
                destination_path: plan.destination_path.clone(),
                file_name: plan.file_name.clone(),
                file_size: plan.file_size,
                status: "failed".into(),
                message: Some("Source file no longer exists".into()),
                undone: false,
            };
            let _ = db.record_operation(&op, None);
            ops.push(op);
            continue;
        }

        if !plan.will_skip && is_file_locked_by_other_process(src) {
            skipped += 1;
            let op = HistoryOperation {
                id: Uuid::new_v4().to_string(),
                batch_id: batch_id.clone(),
                timestamp: ts,
                rule_id: plan.rule_id.clone(),
                rule_name: plan.rule_name.clone(),
                rule_color: plan.rule_color.clone(),
                action: plan.action_kind.clone(),
                source_path: plan.source_path.clone(),
                destination_path: plan.destination_path.clone(),
                file_name: plan.file_name.clone(),
                file_size: plan.file_size,
                status: "skipped".into(),
                message: Some("File is currently open/locked by another process".into()),
                undone: false,
            };
            let _ = db.record_operation(&op, None);
            ops.push(op);
            continue;
        }

        if plan.will_skip {
            skipped += 1;
            let status = if plan.is_exact_duplicate {
                "duplicate_skipped"
            } else {
                "skipped"
            };
            let op = HistoryOperation {
                id: Uuid::new_v4().to_string(),
                batch_id: batch_id.clone(),
                timestamp: ts,
                rule_id: plan.rule_id.clone(),
                rule_name: plan.rule_name.clone(),
                rule_color: plan.rule_color.clone(),
                action: plan.action_kind.clone(),
                source_path: plan.source_path.clone(),
                destination_path: plan.destination_path.clone(),
                file_name: plan.file_name.clone(),
                file_size: plan.file_size,
                status: status.into(),
                message: plan.conflict_note.clone(),
                undone: false,
            };
            let _ = db.record_operation(&op, None);
            ops.push(op);
            continue;
        }

        let rule_opt = config.rules.iter().find(|r| r.id == plan.rule_id);
        let hash = if plan.is_exact_duplicate {
            blake3_file_hash(src).ok()
        } else {
            None
        };

        let result: Result<(String, Option<String>, Option<String>), String> =
            match plan.action_kind.as_str() {
                "move" => {
                    if let Some(dst_str) = &plan.destination_path {
                        let mut dst = PathBuf::from(dst_str);
                        // Re-check collision atomically at execution time for rename policies
                        let policy = rule_opt
                            .and_then(|r| r.conflict_policy.as_ref())
                            .unwrap_or(&config.default_conflict_policy);
                        if dst.exists()
                            && matches!(
                                policy,
                                ConflictPolicy::Rename
                                    | ConflictPolicy::SkipDuplicateElseRename
                                    | ConflictPolicy::TrashDuplicateElseRename
                            )
                        {
                            if let (Some(parent), Some(fname)) = (
                                dst.parent(),
                                dst.file_name().map(|s| s.to_string_lossy().to_string()),
                            ) {
                                dst = next_unique_path(parent, &fname);
                            }
                        }
                        safe_move_file(src, &dst).map(|_| {
                            (
                                "success".into(),
                                Some(dst.to_string_lossy().to_string()),
                                plan.conflict_note.clone(),
                            )
                        })
                    } else {
                        Err("Missing destination path".into())
                    }
                }
                "copy" => {
                    if let Some(dst_str) = &plan.destination_path {
                        let dst = Path::new(dst_str);
                        if let Some(parent) = dst.parent() {
                            let _ = std::fs::create_dir_all(parent);
                        }
                        std::fs::copy(src, dst)
                            .map_err(|e| format!("Copy failed: {}", e))
                            .map(|_| {
                                (
                                    "success".into(),
                                    Some(dst_str.clone()),
                                    plan.conflict_note.clone(),
                                )
                            })
                    } else {
                        Err("Missing destination path".into())
                    }
                }
                "trash_duplicate" => trash::delete(src)
                    .map_err(|e| format!("Failed sending duplicate to Recycle Bin: {}", e))
                    .map(|_| {
                        (
                            "duplicate_trashed".into(),
                            plan.destination_path.clone(),
                            Some("Exact duplicate moved to Recycle Bin".into()),
                        )
                    }),
                "trash" => trash::delete(src)
                    .map_err(|e| format!("Failed sending file to Recycle Bin: {}", e))
                    .map(|_| ("success".into(), None, Some("Moved to Recycle Bin".into()))),
                "extract_zip" => {
                    if let Some(dst_str) = &plan.destination_path {
                        let dst = Path::new(dst_str);
                        safe_extract_zip(src, dst).map(|extracted_count| {
                            let trash_archive = matches!(
                                rule_opt.map(|r| &r.action),
                                Some(RuleAction::ExtractZip {
                                    trash_archive: true,
                                    ..
                                })
                            );
                            if trash_archive {
                                let _ = trash::delete(src);
                            }
                            (
                                "success".into(),
                                Some(dst_str.clone()),
                                Some(format!("Extracted {} files", extracted_count)),
                            )
                        })
                    } else {
                        Err("Missing extract destination".into())
                    }
                }
                other => Err(format!("Unsupported action '{}'", other)),
            };

        match result {
            Ok((status, final_dest, msg)) => {
                succeeded += 1;
                total_bytes += plan.file_size;
                let op = HistoryOperation {
                    id: Uuid::new_v4().to_string(),
                    batch_id: batch_id.clone(),
                    timestamp: ts,
                    rule_id: plan.rule_id.clone(),
                    rule_name: plan.rule_name.clone(),
                    rule_color: plan.rule_color.clone(),
                    action: plan.action_kind.clone(),
                    source_path: plan.source_path.clone(),
                    destination_path: final_dest,
                    file_name: plan.file_name.clone(),
                    file_size: plan.file_size,
                    status,
                    message: msg,
                    undone: false,
                };
                let _ = db.record_operation(&op, hash.as_deref());
                ops.push(op);
            }
            Err(err) => {
                failed += 1;
                let op = HistoryOperation {
                    id: Uuid::new_v4().to_string(),
                    batch_id: batch_id.clone(),
                    timestamp: ts,
                    rule_id: plan.rule_id.clone(),
                    rule_name: plan.rule_name.clone(),
                    rule_color: plan.rule_color.clone(),
                    action: plan.action_kind.clone(),
                    source_path: plan.source_path.clone(),
                    destination_path: plan.destination_path.clone(),
                    file_name: plan.file_name.clone(),
                    file_size: plan.file_size,
                    status: "failed".into(),
                    message: Some(err),
                    undone: false,
                };
                let _ = db.record_operation(&op, None);
                ops.push(op);
            }
        }
    }

    if !ops.is_empty() {
        let _ = db.record_batch(&batch_id, &now_str, trigger, succeeded, total_bytes);
    }

    ExecutionSummary {
        batch_id,
        succeeded,
        skipped,
        failed,
        total_bytes,
        operations: ops,
    }
}

/// Undo a single recorded operation safely, invoking `on_restore_path` BEFORE moving the file
/// back so the live watcher suppresses re-sorting it (fixing the v1 infinite undo loop!).
pub fn undo_single_operation<F>(
    op_id: &str,
    db: &HistoryDb,
    mut on_restore_path: F,
) -> Result<UndoSummary, String>
where
    F: FnMut(&Path),
{
    let Some(op) = db.get_operation(op_id)? else {
        return Err("Operation not found in history".into());
    };
    if op.undone {
        return Ok(UndoSummary {
            restored: 0,
            failed: 0,
            messages: vec!["Already undone".into()],
        });
    }
    if op.status != "success" {
        return Err(format!("Cannot undo operation with status '{}'", op.status));
    }

    match op.action.as_str() {
        "move" => {
            let Some(dst_str) = op.destination_path.as_deref() else {
                return Err("No destination recorded for move".into());
            };
            let current = Path::new(dst_str);
            let original = Path::new(&op.source_path);
            if !current.exists() {
                return Err(format!("File no longer exists at '{}'", dst_str));
            }
            if original.exists() {
                return Err(format!(
                    "Cannot restore: '{}' already exists at original location",
                    op.file_name
                ));
            }
            on_restore_path(original);
            safe_move_file(current, original)?;
            db.mark_operation_undone(&op.id)?;
            Ok(UndoSummary {
                restored: 1,
                failed: 0,
                messages: vec![format!("Restored {} to original folder", op.file_name)],
            })
        }
        "copy" => {
            let Some(dst_str) = op.destination_path.as_deref() else {
                return Err("No destination recorded for copy".into());
            };
            let copied = Path::new(dst_str);
            if copied.exists() {
                trash::delete(copied)
                    .map_err(|e| format!("Failed removing copied file: {}", e))?;
            }
            db.mark_operation_undone(&op.id)?;
            Ok(UndoSummary {
                restored: 1,
                failed: 0,
                messages: vec![format!("Removed copied file {}", op.file_name)],
            })
        }
        other => Err(format!(
            "Action '{}' cannot be automatically undone (check Recycle Bin if trashed)",
            other
        )),
    }
}

/// Undo an entire batch of operations cleanly.
pub fn undo_batch<F>(
    batch_id: &str,
    db: &HistoryDb,
    mut on_restore_path: F,
) -> Result<UndoSummary, String>
where
    F: FnMut(&Path),
{
    let ops = db.get_batch_operations(batch_id)?;
    let mut restored = 0usize;
    let mut failed = 0usize;
    let mut messages = Vec::new();

    for op in ops {
        if op.undone || op.status != "success" {
            continue;
        }
        match undo_single_operation(&op.id, db, &mut on_restore_path) {
            Ok(res) => {
                restored += res.restored;
                messages.extend(res.messages);
            }
            Err(e) => {
                failed += 1;
                messages.push(format!("{}: {}", op.file_name, e));
            }
        }
    }

    if restored > 0 && failed == 0 {
        let _ = db.mark_batch_undone(batch_id);
    }

    Ok(UndoSummary {
        restored,
        failed,
        messages,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::default_config;
    use crate::models::{Condition, MatchMode};

    #[test]
    fn dry_run_execute_duplicate_detection_and_undo_roundtrip() {
        let root = tempfile::tempdir().unwrap();
        let downloads = root.path().join("Downloads");
        let dest = root.path().join("Dest");
        std::fs::create_dir_all(&downloads).unwrap();
        std::fs::create_dir_all(&dest).unwrap();

        let db = HistoryDb::open(&root.path().join("hist.db")).unwrap();

        let mut cfg = default_config();
        cfg.destination_base = dest.to_string_lossy().to_string();
        cfg.watched_folders[0].path = downloads.to_string_lossy().to_string();
        cfg.rules = vec![Rule {
            id: "cad".into(),
            name: "Modeling".into(),
            color: "#06b6d4".into(),
            enabled: true,
            match_mode: MatchMode::All,
            conditions: vec![Condition::Extension {
                values: vec![".stl".into()],
            }],
            action: RuleAction::Move {
                destination_template: "{dest}/{category}/{ext_upper}".into(),
                rename_template: None,
            },
            conflict_policy: Some(ConflictPolicy::SkipDuplicateElseRename),
            stop_processing: true,
        }];

        // Create file 1 and run plan + execute
        let f1 = downloads.join("part.stl");
        std::fs::write(&f1, b"solid mesh data 12345").unwrap();

        let plans = plan_folders(&cfg, None);
        assert_eq!(plans.len(), 1);
        assert!(!plans[0].will_skip);

        let summary = execute_plans(&plans, &cfg, &db, "test");
        assert_eq!(summary.succeeded, 1);
        assert!(!f1.exists());
        let expected_dest = dest.join("Modeling").join("STL").join("part.stl");
        assert!(expected_dest.exists());

        // Drop exact duplicate -> should be detected and skipped!
        std::fs::write(&f1, b"solid mesh data 12345").unwrap();
        let dup_plans = plan_folders(&cfg, None);
        assert_eq!(dup_plans.len(), 1);
        assert!(dup_plans[0].is_exact_duplicate);
        assert!(dup_plans[0].will_skip);

        // Remove the duplicate test file so we can verify Undo restores original cleanly
        std::fs::remove_file(&f1).unwrap();
        let mut guarded_paths = Vec::new();
        let undo = undo_batch(&summary.batch_id, &db, |p| {
            guarded_paths.push(p.to_path_buf());
        })
        .unwrap();
        assert_eq!(undo.restored, 1);
        assert!(f1.exists());
        assert!(!expected_dest.exists());
        assert_eq!(guarded_paths.len(), 1);
    }

    #[test]
    fn skips_self_move_cycle_and_handles_rename_and_zip_extraction() {
        use std::io::Write;

        let root = tempfile::tempdir().unwrap();
        let src_dir = root.path().join("Downloads");
        let dest_dir = root.path().join("Extracted");
        std::fs::create_dir_all(&src_dir).unwrap();
        std::fs::create_dir_all(&dest_dir).unwrap();
        let db = HistoryDb::open(&root.path().join("hist2.db")).unwrap();

        // Build a valid ZIP archive containing a normal file
        let zip_path = src_dir.join("bundle.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("hello.txt", opts).unwrap();
            zw.write_all(b"extracted payload").unwrap();
            zw.finish().unwrap();
        }

        // Build a self-cycle file
        let self_file = src_dir.join("same.txt");
        std::fs::write(&self_file, b"stay put").unwrap();

        let mut cfg = default_config();
        cfg.destination_base = dest_dir.to_string_lossy().to_string();
        cfg.watched_folders[0].path = src_dir.to_string_lossy().to_string();
        cfg.rules = vec![
            Rule {
                id: "extract".into(),
                name: "Archives".into(),
                color: "#6366f1".into(),
                enabled: true,
                match_mode: MatchMode::All,
                conditions: vec![Condition::Extension {
                    values: vec![".zip".into()],
                }],
                action: RuleAction::ExtractZip {
                    destination_template: "{dest}".into(),
                    create_subfolder: true,
                    trash_archive: false,
                },
                conflict_policy: None,
                stop_processing: true,
            },
            Rule {
                id: "cycle".into(),
                name: "SelfCycle".into(),
                color: "#ef4444".into(),
                enabled: true,
                match_mode: MatchMode::All,
                conditions: vec![Condition::Extension {
                    values: vec![".txt".into()],
                }],
                action: RuleAction::Move {
                    destination_template: src_dir.to_string_lossy().to_string(),
                    rename_template: None,
                },
                conflict_policy: None,
                stop_processing: true,
            },
        ];

        let plans = plan_folders(&cfg, None);
        assert_eq!(plans.len(), 2);

        let cycle_plan = plans.iter().find(|p| p.rule_id == "cycle").unwrap();
        assert!(cycle_plan.will_skip, "Self-move cycle must be skipped safely");

        let summary = execute_plans(&plans, &cfg, &db, "test");
        assert_eq!(summary.succeeded, 1);
        assert_eq!(summary.skipped, 1);
        assert!(dest_dir.join("bundle").join("hello.txt").exists());
        assert_eq!(
            std::fs::read_to_string(dest_dir.join("bundle").join("hello.txt")).unwrap(),
            "extracted payload"
        );
    }

    #[cfg(windows)]
    #[test]
    fn detects_active_shared_write_download_handle_and_skips_safely() {
        let root = tempfile::tempdir().unwrap();
        let src_dir = root.path().join("Downloads");
        let dest_dir = root.path().join("Videos");
        std::fs::create_dir_all(&src_dir).unwrap();
        std::fs::create_dir_all(&dest_dir).unwrap();

        let movie = src_dir.join("big_download.mkv");
        // Simulate a downloader (curl/yt-dlp/browser) holding an open write handle WITH share flags
        let open_handle = OpenOptions::new()
            .create(true)
            .write(true)
            .share_mode(1 | 2) // FILE_SHARE_READ | FILE_SHARE_WRITE
            .open(&movie)
            .unwrap();

        assert!(
            is_file_locked_by_other_process(&movie),
            "Must detect active write handle even when opened with FILE_SHARE_READ|WRITE"
        );

        let mut cfg = default_config();
        cfg.destination_base = dest_dir.to_string_lossy().to_string();
        cfg.watched_folders[0].path = src_dir.to_string_lossy().to_string();

        let plans = plan_folders(&cfg, None);
        assert_eq!(plans.len(), 1);
        assert!(plans[0].will_skip, "Planner must skip actively downloading file");

        // Close handle (download finishes) -> now unlocked and ready to move!
        drop(open_handle);
        assert!(!is_file_locked_by_other_process(&movie));
        let plans_after = plan_folders(&cfg, None);
        assert_eq!(plans_after.len(), 1);
        assert!(!plans_after[0].will_skip);
    }
}
