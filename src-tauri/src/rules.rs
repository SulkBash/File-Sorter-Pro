use crate::models::{
    CompareOp, Condition, ConditionResult, FileSnapshot, MatchMode, Rule, RuleConflict, RuleTrace,
};
use chrono::Utc;
use globset::{Glob, GlobBuilder};
use regex::Regex;
use std::collections::HashSet;
use std::fs::File;
use std::io::Read;
use std::path::Path;

/// Build a `FileSnapshot` from an on-disk file, including magic-byte MIME detection.
pub fn inspect_file(path: &Path, source_folder_name: &str) -> Result<FileSnapshot, String> {
    let meta = std::fs::metadata(path)
        .map_err(|e| format!("Failed to read metadata for '{}': {}", path.display(), e))?;
    if !meta.is_file() {
        return Err(format!("Path is not a file: {}", path.display()));
    }

    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let extension = path
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy().to_lowercase()))
        .unwrap_or_default();

    let modified_ts = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or_else(|| Utc::now().timestamp());

    let detected_mime = detect_mime_from_magic(path);

    Ok(FileSnapshot {
        path: path.to_string_lossy().to_string(),
        file_name,
        stem,
        extension,
        size_bytes: meta.len(),
        modified_ts,
        detected_mime,
        source_folder_name: source_folder_name.to_string(),
    })
}

/// Detect real file MIME type from the first 8 KB magic bytes.
pub fn detect_mime_from_magic(path: &Path) -> Option<String> {
    let mut f = File::open(path).ok()?;
    let mut buf = [0u8; 8192];
    let n = f.read(&mut buf).ok()?;
    if n == 0 {
        return None;
    }
    infer::get(&buf[..n]).map(|k| k.mime_type().to_string())
}

/// Check whether a filename matches any glob ignore pattern (case-insensitive on Windows).
pub fn matching_ignore_pattern(file_name: &str, patterns: &[String]) -> Option<String> {
    let lower_name = file_name.to_lowercase();
    for pat in patterns {
        let trimmed = pat.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(glob) = GlobBuilder::new(&trimmed.to_lowercase())
            .case_insensitive(true)
            .build()
        {
            if glob.compile_matcher().is_match(&lower_name) {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn compare_u64(val: u64, op: &CompareOp, threshold: u64) -> bool {
    match op {
        CompareOp::Gt => val > threshold,
        CompareOp::Gte => val >= threshold,
        CompareOp::Lt => val < threshold,
        CompareOp::Lte => val <= threshold,
    }
}

fn op_symbol(op: &CompareOp) -> &'static str {
    match op {
        CompareOp::Gt => ">",
        CompareOp::Gte => ">=",
        CompareOp::Lt => "<",
        CompareOp::Lte => "<=",
    }
}

pub fn normalize_ext(ext: &str) -> String {
    let trimmed = ext.trim().to_lowercase();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with('.') {
        trimmed
    } else {
        format!(".{}", trimmed)
    }
}

pub fn evaluate_condition(cond: &Condition, file: &FileSnapshot, now_ts: i64) -> ConditionResult {
    match cond {
        Condition::Extension { values } => {
            let normalized: Vec<String> = values
                .iter()
                .map(|v| normalize_ext(v))
                .filter(|v| !v.is_empty())
                .collect();
            let file_ext = file.extension.to_lowercase();
            let matched = !file_ext.is_empty() && normalized.iter().any(|e| e == &file_ext);
            ConditionResult {
                description: format!("Extension in [{}]", normalized.join(", ")),
                matched,
            }
        }
        Condition::FilenameContains {
            value,
            case_sensitive,
        } => {
            let matched = if value.is_empty() {
                false
            } else if *case_sensitive {
                file.file_name.contains(value)
            } else {
                file.file_name.to_lowercase().contains(&value.to_lowercase())
            };
            ConditionResult {
                description: format!("Filename contains '{}'", value),
                matched,
            }
        }
        Condition::FilenameGlob { pattern } => {
            let matched = Glob::new(&pattern.to_lowercase())
                .map(|g| g.compile_matcher().is_match(file.file_name.to_lowercase()))
                .unwrap_or(false);
            ConditionResult {
                description: format!("Filename matches glob '{}'", pattern),
                matched,
            }
        }
        Condition::FilenameRegex { pattern } => {
            let matched = Regex::new(pattern)
                .map(|re| re.is_match(&file.file_name))
                .unwrap_or(false);
            ConditionResult {
                description: format!("Filename matches regex /{}/", pattern),
                matched,
            }
        }
        Condition::FileSize { operator, bytes } => {
            let matched = compare_u64(file.size_bytes, operator, *bytes);
            ConditionResult {
                description: format!("File size {} {} B", op_symbol(operator), bytes),
                matched,
            }
        }
        Condition::FileAgeDays { operator, days } => {
            let age_secs = (now_ts - file.modified_ts).max(0) as u64;
            let age_days = age_secs / 86_400;
            let matched = compare_u64(age_days, operator, *days);
            ConditionResult {
                description: format!("File age {} {} days (actual: {}d)", op_symbol(operator), days, age_days),
                matched,
            }
        }
        Condition::MimeType { prefixes } => {
            let matched = match &file.detected_mime {
                Some(mime) => {
                    let m = mime.to_lowercase();
                    prefixes
                        .iter()
                        .map(|p| p.trim().to_lowercase())
                        .filter(|p| !p.is_empty())
                        .any(|p| m.starts_with(&p))
                }
                None => false,
            };
            ConditionResult {
                description: format!(
                    "MIME starts with [{}] (detected: {})",
                    prefixes.join(", "),
                    file.detected_mime.as_deref().unwrap_or("unknown")
                ),
                matched,
            }
        }
    }
}

pub fn evaluate_rule(rule: &Rule, file: &FileSnapshot, now_ts: i64) -> RuleTrace {
    let conditions: Vec<ConditionResult> = rule
        .conditions
        .iter()
        .map(|c| evaluate_condition(c, file, now_ts))
        .collect();

    let matched = if !rule.enabled || conditions.is_empty() {
        false
    } else {
        match rule.match_mode {
            MatchMode::All => conditions.iter().all(|c| c.matched),
            MatchMode::Any => conditions.iter().any(|c| c.matched),
            MatchMode::None => conditions.iter().all(|c| !c.matched),
        }
    };

    RuleTrace {
        rule_id: rule.id.clone(),
        rule_name: rule.name.clone(),
        rule_color: rule.color.clone(),
        enabled: rule.enabled,
        matched,
        conditions,
    }
}

/// Evaluate rules in priority order; returns the first matching rule and full trace.
pub fn evaluate_rules<'a>(
    rules: &'a [Rule],
    allowed_rule_ids: Option<&[String]>,
    file: &FileSnapshot,
    now_ts: i64,
) -> (Option<&'a Rule>, Vec<RuleTrace>) {
    let mut traces = Vec::with_capacity(rules.len());
    let mut winner: Option<&'a Rule> = None;

    for rule in rules {
        if let Some(ids) = allowed_rule_ids {
            if !ids.iter().any(|id| id == &rule.id) {
                continue;
            }
        }
        let trace = evaluate_rule(rule, file, now_ts);
        if winner.is_none() && trace.matched {
            winner = Some(rule);
        }
        traces.push(trace);
    }

    (winner, traces)
}

/// Detect overlapping extension rules so the UI can surface priority warnings.
pub fn detect_rule_conflicts(rules: &[Rule]) -> Vec<RuleConflict> {
    let mut ext_sets: Vec<(&Rule, HashSet<String>)> = Vec::new();
    for rule in rules.iter().filter(|r| r.enabled) {
        let mut exts = HashSet::new();
        for cond in &rule.conditions {
            if let Condition::Extension { values } = cond {
                for v in values {
                    let norm = normalize_ext(v);
                    if !norm.is_empty() {
                        exts.insert(norm);
                    }
                }
            }
        }
        if !exts.is_empty() && rule.conditions.len() == 1 {
            ext_sets.push((rule, exts));
        }
    }

    let mut conflicts = Vec::new();
    let mut seen_pairs: HashSet<(String, String)> = HashSet::new();
    for i in 0..ext_sets.len() {
        for j in (i + 1)..ext_sets.len() {
            let (ra, set_a) = &ext_sets[i];
            let (rb, set_b) = &ext_sets[j];
            let mut overlap: Vec<String> = set_a.intersection(set_b).cloned().collect();
            if !overlap.is_empty() {
                overlap.sort();
                let key = (ra.id.clone(), rb.id.clone());
                if seen_pairs.insert(key) {
                    conflicts.push(RuleConflict {
                        rule_a_id: ra.id.clone(),
                        rule_a_name: ra.name.clone(),
                        rule_b_id: rb.id.clone(),
                        rule_b_name: rb.name.clone(),
                        overlapping_extensions: overlap,
                    });
                }
            }
        }
    }
    conflicts
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::RuleAction;

    fn sample_snapshot() -> FileSnapshot {
        FileSnapshot {
            path: "C:\\Downloads\\Invoice_2026_Acme.pdf".to_string(),
            file_name: "Invoice_2026_Acme.pdf".to_string(),
            stem: "Invoice_2026_Acme".to_string(),
            extension: ".pdf".to_string(),
            size_bytes: 5_000_000,
            modified_ts: 1_700_000_000,
            detected_mime: Some("application/pdf".to_string()),
            source_folder_name: "Downloads".to_string(),
        }
    }

    #[test]
    fn matches_composable_all_conditions() {
        let rule = Rule {
            id: "r1".into(),
            name: "Invoices".into(),
            color: "#38bdf8".into(),
            enabled: true,
            match_mode: MatchMode::All,
            conditions: vec![
                Condition::Extension {
                    values: vec!["pdf".into()],
                },
                Condition::FilenameGlob {
                    pattern: "invoice_*".into(),
                },
                Condition::FileSize {
                    operator: CompareOp::Gte,
                    bytes: 1_000_000,
                },
                Condition::MimeType {
                    prefixes: vec!["application/pdf".into()],
                },
            ],
            action: RuleAction::Move {
                destination_template: "{dest}/Invoices/{year}".into(),
                rename_template: None,
            },
            conflict_policy: None,
            stop_processing: true,
        };

        let trace = evaluate_rule(&rule, &sample_snapshot(), 1_705_000_000);
        assert!(trace.matched);
        assert_eq!(trace.conditions.len(), 4);
    }

    #[test]
    fn ignore_pattern_matches_browser_temps_and_system_files() {
        let pats = vec![
            "*.crdownload".into(),
            "desktop.ini".into(),
            "~$*".into(),
        ];
        assert!(matching_ignore_pattern("movie.mp4.crdownload", &pats).is_some());
        assert!(matching_ignore_pattern("Desktop.INI", &pats).is_some());
        assert!(matching_ignore_pattern("~$report.docx", &pats).is_some());
        assert!(matching_ignore_pattern("report.docx", &pats).is_none());
    }

    #[test]
    fn detects_extension_conflicts_between_rules() {
        let r1 = Rule {
            id: "1".into(),
            name: "Books".into(),
            color: "#fff".into(),
            enabled: true,
            match_mode: MatchMode::All,
            conditions: vec![Condition::Extension {
                values: vec![".pdf".into(), ".epub".into()],
            }],
            action: RuleAction::Ignore,
            conflict_policy: None,
            stop_processing: true,
        };
        let r2 = Rule {
            id: "2".into(),
            name: "Docs".into(),
            color: "#fff".into(),
            enabled: true,
            match_mode: MatchMode::All,
            conditions: vec![Condition::Extension {
                values: vec!["pdf".into(), ".docx".into()],
            }],
            action: RuleAction::Ignore,
            conflict_policy: None,
            stop_processing: true,
        };
        let conflicts = detect_rule_conflicts(&[r1, r2]);
        assert_eq!(conflicts.len(), 1);
        assert_eq!(conflicts[0].overlapping_extensions, vec![".pdf"]);
    }
}
