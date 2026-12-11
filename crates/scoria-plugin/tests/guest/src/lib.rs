//! The guest of `tests/host.rs`: commands that behave, one for each thing a
//! plugin should not do, and the vault calls each capability gates.

wit_bindgen::generate!({
    world: "plugin",
    path: "../../wit",
});

use scoria::plugin::{vault, workspace};

struct TestGuest;

fn command(id: &str, name: &str, has_check: bool) -> Command {
    Command {
        id: id.into(),
        name: name.into(),
        has_check,
    }
}

/// Adds a line to the end of a note, through `vault.read` and `vault.modify`.
fn append(path: &str) -> Result<(), String> {
    let mut text = vault::read(path)?;
    if !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str("Appended by the test guest.\n");
    vault::modify(path, &text)
}

#[allow(clippy::empty_loop)]
fn spin() -> ! {
    loop {}
}

impl Guest for TestGuest {
    fn commands() -> Vec<Command> {
        vec![
            command("count-words", "Count words", true),
            command("append-line", "Append a line", false),
            command("read-other", "Read another note", false),
            command("spin", "Never return", false),
            command("crash", "Trap", false),
            command("slow-check", "Never answer its check", true),
            command("append-other", "Append a line to Other.md", false),
            command("same-other", "Write Other.md back unchanged", false),
            command("append-then-fail", "Append to Other.md, then fail", false),
        ]
    }

    fn check(id: String, active_path: Option<String>) -> bool {
        match id.as_str() {
            "count-words" => active_path.is_some_and(|path| path.ends_with(".md")),
            "slow-check" => spin(),
            _ => false,
        }
    }

    fn run(id: String, active_path: Option<String>) -> Result<(), String> {
        match id.as_str() {
            "count-words" => {
                let path = active_path.ok_or("no active note")?;
                let words = vault::read(&path)?.split_whitespace().count();
                workspace::notice(&format!("{path}: {words} words"));
                Ok(())
            }
            "append-line" => {
                let path = active_path.ok_or("no active note")?;
                let mut text = vault::read(&path)?;
                if !text.ends_with('\n') {
                    text.push('\n');
                }
                text.push_str("Appended by the test guest.\n");
                vault::modify(&path, &text)?;
                workspace::notice("Appended");
                Ok(())
            }
            "read-other" => {
                let text = vault::read("Other.md")?;
                workspace::notice(&format!("Other.md: {} bytes", text.len()));
                Ok(())
            }
            "append-other" => {
                append("Other.md")?;
                // What it wrote is what it reads back, before it is on disk.
                let text = vault::read("Other.md")?;
                workspace::notice(&format!("Other.md: {} bytes", text.len()));
                Ok(())
            }
            "same-other" => vault::modify("Other.md", &vault::read("Other.md")?),
            "append-then-fail" => {
                append("Other.md")?;
                Err("failed after the change".into())
            }
            "spin" => spin(),
            "crash" => unreachable!("the test guest's trap"),
            other => Err(format!("unknown command {other}")),
        }
    }
}

export!(TestGuest);
