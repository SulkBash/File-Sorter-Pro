use crate::models::FileSnapshot;
use chrono::{DateTime, Local, TimeZone};
use std::path::{Component, Path, PathBuf};

/// Sanitize a single filename component for Windows filesystems.
pub fn sanitize_filename_component(input: &str) -> String {
    let invalid = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
    let cleaned: String = input
        .chars()
        .map(|c| {
            if invalid.contains(&c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        "unnamed".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Produce a clean filename stem (collapsing whitespace and unsafe characters).
pub fn clean_stem(stem: &str) -> String {
    let mut out = String::with_capacity(stem.len());
    let mut prev_sep = false;
    for ch in stem.chars() {
        if ch.is_alphanumeric() {
            out.push(ch);
            prev_sep = false;
        } else if (ch == ' ' || ch == '-' || ch == '_') && !prev_sep && !out.is_empty() {
            out.push('_');
            prev_sep = true;
        }
    }
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() {
        sanitize_filename_component(stem)
    } else {
        trimmed.to_string()
    }
}

fn expand_tilde(path_str: &str) -> String {
    if let Some(rest) = path_str.strip_prefix("~/").or_else(|| path_str.strip_prefix("~\\")) {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest).to_string_lossy().to_string();
        }
    } else if path_str == "~" {
        if let Some(home) = dirs::home_dir() {
            return home.to_string_lossy().to_string();
        }
    }
    path_str.to_string()
}

fn format_tokens(
    template: &str,
    file: &FileSnapshot,
    destination_base: &str,
    category_name: &str,
) -> String {
    let dt: DateTime<Local> = Local
        .timestamp_opt(file.modified_ts, 0)
        .single()
        .unwrap_or_else(Local::now);

    let ext_no_dot = file.extension.trim_start_matches('.');
    let ext_lower = ext_no_dot.to_lowercase();
    let ext_upper = if ext_lower.is_empty() {
        "NO_EXT".to_string()
    } else {
        ext_lower.to_uppercase()
    };

    let safe_cat = sanitize_filename_component(category_name);
    let safe_source = sanitize_filename_component(&file.source_folder_name);
    let safe_stem = sanitize_filename_component(&file.stem);
    let cleaned_stem = clean_stem(&file.stem);

    template
        .replace("{dest}", destination_base.trim_end_matches(['/', '\\']))
        .replace("{category}", &safe_cat)
        .replace("{year}", &dt.format("%Y").to_string())
        .replace("{month}", &dt.format("%m").to_string())
        .replace("{month_name}", &dt.format("%b").to_string())
        .replace("{day}", &dt.format("%d").to_string())
        .replace("{date}", &dt.format("%Y-%m-%d").to_string())
        .replace("{ext}", &ext_lower)
        .replace("{ext_upper}", &ext_upper)
        .replace("{stem}", &safe_stem)
        .replace("{clean_stem}", &cleaned_stem)
        .replace("{filename}", &file.file_name)
        .replace("{source_folder}", &safe_source)
}

/// Render a destination directory template into a safe, normalized `PathBuf`.
pub fn render_destination_dir(
    template: &str,
    file: &FileSnapshot,
    destination_base: &str,
    category_name: &str,
) -> Result<PathBuf, String> {
    let trimmed = template.trim();
    if trimmed.is_empty() {
        return Err("Destination template cannot be empty".to_string());
    }

    let expanded_base = expand_tilde(destination_base);
    let expanded_tpl = expand_tilde(trimmed);
    let rendered = format_tokens(&expanded_tpl, file, &expanded_base, category_name);

    let raw_path = PathBuf::from(&rendered);
    // Reject path traversal segments (`..`)
    for comp in raw_path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(format!(
                "Destination path '{}' contains forbidden parent traversal ('..')",
                rendered
            ));
        }
    }

    let final_path = if raw_path.is_absolute() {
        raw_path
    } else {
        Path::new(&expanded_base).join(raw_path)
    };

    Ok(final_path)
}

/// Render an optional rename template into a safe filename (preserving extension if omitted).
pub fn render_filename(
    rename_template: Option<&str>,
    file: &FileSnapshot,
    destination_base: &str,
    category_name: &str,
) -> String {
    let Some(tpl) = rename_template.map(str::trim).filter(|s| !s.is_empty()) else {
        return file.file_name.clone();
    };

    let expanded_base = expand_tilde(destination_base);
    let rendered = format_tokens(tpl, file, &expanded_base, category_name);
    let sanitized = sanitize_filename_component(&rendered);

    // Ensure extension is preserved if template didn't include it
    if !file.extension.is_empty() && !sanitized.to_lowercase().ends_with(&file.extension.to_lowercase()) {
        format!("{}{}", sanitized, file.extension)
    } else {
        sanitized
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_file() -> FileSnapshot {
        FileSnapshot {
            path: "C:\\Users\\kevin\\Downloads\\Cat Bowl Deep.stl".to_string(),
            file_name: "Cat Bowl Deep.stl".to_string(),
            stem: "Cat Bowl Deep".to_string(),
            extension: ".stl".to_string(),
            size_bytes: 2048,
            modified_ts: 1735320000, // 2024-12-27
            detected_mime: None,
            source_folder_name: "Downloads".to_string(),
        }
    }

    #[test]
    fn renders_dynamic_destination_tokens() {
        let f = sample_file();
        let dest = render_destination_dir(
            "{dest}/{category}/{ext_upper}/{year}-{month}",
            &f,
            "C:\\Users\\kevin",
            "Modeling",
        )
        .unwrap();
        let s = dest.to_string_lossy().replace('\\', "/");
        assert!(s.contains("C:/Users/kevin/Modeling/STL/2024-12"));
    }

    #[test]
    fn rejects_parent_traversal() {
        let f = sample_file();
        let res = render_destination_dir("{dest}/../Windows/System32", &f, "C:\\Users\\kevin", "Bad");
        assert!(res.is_err());
    }

    #[test]
    fn renders_rename_template_and_preserves_ext() {
        let f = sample_file();
        let name = render_filename(Some("{date}_{clean_stem}"), &f, "C:\\Users\\kevin", "Modeling");
        assert_eq!(name, "2024-12-27_Cat_Bowl_Deep.stl");
    }
}
