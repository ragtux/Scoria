//! Word count and append-line example commands.

wit_bindgen::generate!({
    world: "plugin",
    path: "../../crates/scoria-plugin/wit",
});

use scoria::plugin::{vault, workspace};

struct Example;

impl Guest for Example {
    fn commands() -> Vec<Command> {
        vec![
            Command {
                id: "count-words".into(),
                name: "Count words".into(),
                has_check: true,
            },
            Command {
                id: "append-line".into(),
                name: "Append a line".into(),
                has_check: true,
            },
        ]
    }

    fn check(id: String, active_path: Option<String>) -> bool {
        match id.as_str() {
            "count-words" => active_path.is_some_and(|p| p.ends_with(".md")),
            "append-line" => active_path.is_some_and(|p| p.ends_with(".md")),
            _ => false,
        }
    }

    fn run(id: String, active_path: Option<String>) -> Result<(), String> {
        let path = active_path.ok_or("no active note")?;
        let text = vault::read(&path)?;
        match id.as_str() {
            "count-words" => {
                let words = text.split_whitespace().count();
                workspace::notice(&format!("{path}: {words} words"));
                Ok(())
            }
            "append-line" => {
                let mut next = text;
                if !next.ends_with('\n') {
                    next.push('\n');
                }
                next.push_str("Appended by the example plugin.\n");
                vault::modify(&path, &next)?;
                workspace::notice(&format!("Appended a line to {path}"));
                Ok(())
            }
            other => Err(format!("unknown command {other}")),
        }
    }

    fn code_blocks() -> Vec<String> {
        Vec::new()
    }

    fn process(language: String, _source: String, _path: String) -> Result<String, String> {
        Err(format!("unknown language {language}"))
    }
}

export!(Example);
