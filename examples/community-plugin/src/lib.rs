//! The sample plugin: three commands and a `chart` fence.
//!
//! - *Count words* reads the active note and posts a notice.
//! - *Append a line* changes the active note through its editor.
//! - *Count words in the vault* reads every note, and keeps the last total in
//!   the plugin's `data.json` to say how it moved.
//! - A ` ```chart ` fence of `label: value` lines is drawn as a table of bars.

wit_bindgen::generate!({
    world: "plugin",
    path: "../../crates/scoria-plugin/wit",
});

use scoria::plugin::{data, vault, workspace};

struct Example;

fn command(id: &str, name: &str) -> Command {
    Command {
        id: id.into(),
        name: name.into(),
        has_check: true,
    }
}

fn words(text: &str) -> usize {
    text.split_whitespace().count()
}

/// The number after `"lastTotal":` in the plugin's JSON, if it has one.
fn last_total(json: &str) -> Option<usize> {
    let rest = json.split("\"lastTotal\"").nth(1)?;
    let digits: String = rest
        .trim_start_matches([':', ' ', '\n', '\t'])
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().ok()
}

/// `label: value` lines as a Markdown table with a bar per row, scaled so
/// the largest value is 20 blocks wide.
fn chart(source: &str) -> Result<String, String> {
    let mut rows = Vec::new();
    for (n, line) in source.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (label, value) = line
            .rsplit_once(':')
            .ok_or_else(|| format!("line {}: expected `label: value`", n + 1))?;
        let value: f64 = value
            .trim()
            .parse()
            .map_err(|_| format!("line {}: {:?} is not a number", n + 1, value.trim()))?;
        if value < 0.0 || !value.is_finite() {
            return Err(format!("line {}: a bar cannot be {value}", n + 1));
        }
        rows.push((label.trim().replace('|', "\\|"), value));
    }
    if rows.is_empty() {
        return Err("no `label: value` lines to chart".into());
    }
    let max = rows.iter().map(|(_, v)| *v).fold(0.0, f64::max);
    let mut out = String::from("| Label | Value | |\n| --- | ---: | --- |\n");
    for (label, value) in rows {
        let blocks = if max > 0.0 {
            (value / max * 20.0).round() as usize
        } else {
            0
        };
        let bar = match blocks {
            0 => String::new(),
            n => format!("`{}`", "█".repeat(n)),
        };
        out.push_str(&format!("| {label} | {value} | {bar} |\n"));
    }
    Ok(out)
}

impl Guest for Example {
    fn commands() -> Vec<Command> {
        vec![
            command("count-words", "Count words"),
            command("append-line", "Append a line"),
            command("count-vault-words", "Count words in the vault"),
        ]
    }

    fn check(id: String, active_path: Option<String>) -> bool {
        match id.as_str() {
            "count-words" | "append-line" => active_path.is_some_and(|p| p.ends_with(".md")),
            "count-vault-words" => true,
            _ => false,
        }
    }

    fn run(id: String, active_path: Option<String>) -> Result<(), String> {
        match id.as_str() {
            "count-words" => {
                let path = active_path.ok_or("no active note")?;
                let n = words(&vault::read(&path)?);
                workspace::notice(&format!("{path}: {n} words"));
                Ok(())
            }
            "append-line" => {
                let path = active_path.ok_or("no active note")?;
                let mut next = vault::read(&path)?;
                if !next.ends_with('\n') {
                    next.push('\n');
                }
                next.push_str("Appended by the example plugin.\n");
                vault::modify(&path, &next)?;
                workspace::notice(&format!("Appended a line to {path}"));
                Ok(())
            }
            "count-vault-words" => {
                let mut total = 0;
                let mut notes = 0;
                for file in vault::files()? {
                    if file.path.ends_with(".md") {
                        total += words(&vault::read(&file.path)?);
                        notes += 1;
                    }
                }
                let before = data::load()?.as_deref().and_then(last_total);
                data::save(&format!("{{\n  \"lastTotal\": {total}\n}}"))?;
                let change = match before {
                    Some(before) if before <= total => {
                        format!(", {} more than last time", total - before)
                    }
                    Some(before) => format!(", {} fewer than last time", before - total),
                    None => String::new(),
                };
                workspace::notice(&format!("{total} words in {notes} notes{change}"));
                Ok(())
            }
            other => Err(format!("unknown command {other}")),
        }
    }

    fn code_blocks() -> Vec<String> {
        vec!["chart".into()]
    }

    fn process(language: String, source: String, _path: String) -> Result<String, String> {
        match language.as_str() {
            "chart" => chart(&source),
            other => Err(format!("unknown language {other}")),
        }
    }
}

export!(Example);
