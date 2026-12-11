//! The guest of `tests/host.rs`: commands that behave, one for each thing a
//! plugin should not do, and the vault calls each capability gates.

wit_bindgen::generate!({
    world: "plugin",
    path: "../../wit",
});

use scoria::plugin::{data, metadata, vault, workspace};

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
            command("inspect", "Inspect Other.md", false),
            command("count-runs", "Count its runs in data.json", false),
            command("save-loaded", "Save data.json as loaded", false),
            command("save-garbage", "Save what is not JSON", false),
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
            // What the vault and the metadata cache say about Other.md.
            "inspect" => {
                let files: Vec<String> = vault::files()?.into_iter().map(|f| f.path).collect();
                workspace::notice(&format!("files: {}", files.join(", ")));
                let meta = metadata::file("Other.md")?.ok_or("Other.md has no metadata")?;
                let links: Vec<String> = meta.links.iter().map(|l| l.link.clone()).collect();
                let headings: Vec<String> = meta
                    .headings
                    .iter()
                    .map(|h| format!("{} {}@{}", h.level, h.heading, h.position.start.line))
                    .collect();
                let sections: Vec<String> = meta.sections.iter().map(|s| s.type_.clone()).collect();
                workspace::notice(&format!(
                    "links: {}; headings: {}; sections: {}; tags: {}; frontmatter: {}",
                    links.join(", "),
                    headings.join(", "),
                    sections.join(", "),
                    meta.tags.len(),
                    meta.frontmatter.unwrap_or_default()
                ));
                let none = metadata::file("Missing.md")?;
                workspace::notice(&format!("Missing.md: {}", none.is_some()));
                let target = metadata::resolve("other#Heading|alias", "Note.md")?;
                workspace::notice(&format!("resolves: {target:?}"));
                Ok(())
            }
            // `{"runs":N}`, one more each time, kept the way the plugin
            // writes it.
            "count-runs" => {
                let runs = data::load()?
                    .and_then(|json| {
                        let digits: String = json.chars().filter(char::is_ascii_digit).collect();
                        digits.parse::<u64>().ok()
                    })
                    .unwrap_or(0);
                data::save(&format!("{{\n  \"runs\": {}\n}}", runs + 1))?;
                // A second load sees what this run saved.
                let again = data::load()?.unwrap_or_default();
                workspace::notice(&format!("runs: {}; now {again}", runs + 1));
                Ok(())
            }
            "save-loaded" => data::save(&data::load()?.unwrap_or_else(|| "{}".into())),
            "save-garbage" => data::save("{not json"),
            "append-then-fail" => {
                append("Other.md")?;
                Err("failed after the change".into())
            }
            "spin" => spin(),
            "crash" => unreachable!("the test guest's trap"),
            other => Err(format!("unknown command {other}")),
        }
    }

    fn code_blocks() -> Vec<String> {
        ["test-list", "test-fail", "test-spin", "test-vault"]
            .map(String::from)
            .to_vec()
    }

    fn process(language: String, source: String, source_path: String) -> Result<String, String> {
        match language.as_str() {
            // Each line an item of a list, and where the block was.
            "test-list" => {
                let mut out: String = source.lines().map(|l| format!("- {l}\n")).collect();
                out.push_str(&format!("\nIn *{source_path}*\n"));
                Ok(out)
            }
            "test-fail" => Err(format!("cannot draw {source:?}")),
            "test-spin" => spin(),
            // A processor is answered no vault call, granted or not.
            "test-vault" => Ok(match vault::read(&source) {
                Ok(_) => "read".to_string(),
                Err(error) => format!("refused: {error}"),
            }),
            other => Err(format!("unknown language {other}")),
        }
    }
}

export!(TestGuest);
