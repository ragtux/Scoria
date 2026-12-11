//! The host against a real component: `guest.wasm`, built from `guest/` by
//! `just plugin-guest`, in a vault made for each test.

use scoria_plugin::Runtime;
use scoria_vault::Vault;
use std::time::{Duration, Instant};

const GUEST: &[u8] = include_bytes!("guest.wasm");
const ID: &str = "test-guest";

fn manifest(id: &str, scoria: &str) -> String {
    format!(r#"{{"id":"{id}","name":"Test Guest","version":"0.0.0","scoria":{scoria}}}"#)
}

const ALL: &str = r#"{"apiVersion":1,"readActiveNote":true,"writeActiveNote":true}"#;

/// A vault with the guest installed under `folder`, with that manifest.
fn vault_with(folder: &str, manifest: &str) -> (tempfile::TempDir, Vault) {
    let dir = tempfile::tempdir().expect("a temp dir");
    let plugin = dir.path().join(".obsidian/plugins").join(folder);
    std::fs::create_dir_all(&plugin).expect("the plugin folder");
    std::fs::write(plugin.join("manifest.json"), manifest).expect("the manifest");
    std::fs::write(plugin.join("scoria.wasm"), GUEST).expect("the component");
    let vault = Vault::open(dir.path()).expect("a vault");
    (dir, vault)
}

fn loaded(scoria: &str) -> (tempfile::TempDir, Runtime) {
    let (dir, vault) = vault_with(ID, &manifest(ID, scoria));
    let (runtime, errors) = Runtime::load(&vault, &[ID.to_string()], |_| false);
    assert_eq!(errors, Vec::<String>::new());
    (dir, runtime)
}

fn note(text: &str) -> Option<(String, String)> {
    Some(("Note.md".to_string(), text.to_string()))
}

fn id(command: &str) -> String {
    format!("{ID}:{command}")
}

#[test]
fn commands_are_listed_under_the_plugin_id_and_name() {
    let (_dir, runtime) = loaded(ALL);
    let commands: Vec<(&str, &str)> = runtime
        .commands()
        .map(|c| (c.id.as_str(), c.name.as_str()))
        .collect();
    assert_eq!(commands.len(), 6);
    assert_eq!(
        commands[0],
        ("test-guest:count-words", "Test Guest: Count words")
    );
    assert!(runtime.contains_command("test-guest:append-line"));
    assert!(!runtime.contains_command("test-guest:nothing"));
    assert!(!runtime.contains_command("other:count-words"));
}

#[test]
fn a_plugin_that_is_not_enabled_is_not_loaded() {
    let (_dir, vault) = vault_with(ID, &manifest(ID, ALL));
    let (runtime, errors) = Runtime::load(&vault, &[], |_| false);
    assert!(errors.is_empty());
    assert_eq!(runtime.commands().count(), 0);
}

#[test]
fn the_check_decides_whether_a_command_can_run() {
    let (_dir, mut runtime) = loaded(ALL);
    assert!(runtime.can_run(&id("count-words"), Some("Note.md")));
    assert!(!runtime.can_run(&id("count-words"), Some("Board.canvas")));
    assert!(!runtime.can_run(&id("count-words"), None));
    // No check callback: always offered.
    assert!(runtime.can_run(&id("append-line"), None));
    assert!(runtime
        .run(&id("count-words"), None, false)
        .expect_err("the check refuses")
        .contains("unavailable"));
}

#[test]
fn a_command_reads_the_active_note_and_posts_a_notice() {
    let (_dir, mut runtime) = loaded(ALL);
    let outcome = runtime
        .run(&id("count-words"), note("one two three\n"), false)
        .expect("runs");
    assert_eq!(outcome.notices, ["Note.md: 3 words"]);
    assert_eq!(outcome.replacement, None);
}

#[test]
fn a_command_replaces_the_active_note_only_where_it_may() {
    let (_dir, mut runtime) = loaded(ALL);
    let outcome = runtime
        .run(&id("append-line"), note("one"), true)
        .expect("runs");
    assert_eq!(
        outcome.replacement.as_deref(),
        Some("one\nAppended by the test guest.\n")
    );
    assert_eq!(outcome.notices, ["Appended"]);
    // Reading view: nothing to edit.
    assert!(runtime.run(&id("append-line"), note("one"), false).is_err());
    // Any other path is refused, whatever is in the vault.
    assert!(runtime
        .run(&id("read-other"), note("one"), true)
        .expect_err("only the active note")
        .contains("only the active note"));
    // And the refusals left the plugin running.
    assert!(runtime.run(&id("append-line"), note("one"), true).is_ok());
}

#[test]
fn the_manifest_grants_reading_and_writing_separately() {
    let (_dir, mut read_only) = loaded(r#"{"apiVersion":1,"readActiveNote":true}"#);
    assert!(read_only
        .run(&id("count-words"), note("one two"), true)
        .is_ok());
    assert!(read_only
        .run(&id("append-line"), note("one"), true)
        .expect_err("no write permission")
        .contains("write permission denied"));
    let (_dir, mut nothing) = loaded(r#"{"apiVersion":1}"#);
    assert!(nothing
        .run(&id("count-words"), note("one two"), true)
        .expect_err("no read permission")
        .contains("read permission denied"));
}

#[test]
fn a_large_note_is_within_the_budget() {
    let (_dir, mut runtime) = loaded(ALL);
    // Just under the 2 MiB a note may be.
    let text = "word ".repeat(400_000);
    let outcome = runtime
        .run(&id("count-words"), note(&text), false)
        .expect("runs");
    assert_eq!(outcome.notices, ["Note.md: 400000 words"]);
}

#[test]
fn a_command_that_never_returns_is_stopped_and_the_plugin_goes_on() {
    let (_dir, mut runtime) = loaded(ALL);
    let started = Instant::now();
    let error = runtime
        .run(&id("spin"), note("one"), true)
        .expect_err("stopped");
    assert!(error.contains("time limit"), "{error}");
    assert!(started.elapsed() < Duration::from_secs(5));
    let outcome = runtime
        .run(&id("count-words"), note("one two"), false)
        .expect("the plugin was started again");
    assert_eq!(outcome.notices, ["Note.md: 2 words"]);
}

#[test]
fn a_command_that_traps_leaves_the_others_running() {
    let (_dir, mut runtime) = loaded(ALL);
    let error = runtime
        .run(&id("crash"), note("one"), true)
        .expect_err("trapped");
    assert!(error.contains("the plugin stopped"), "{error}");
    assert!(runtime.can_run(&id("count-words"), Some("Note.md")));
    assert!(runtime
        .run(&id("append-line"), note("one"), true)
        .expect("the plugin was started again")
        .replacement
        .is_some());
}

#[test]
fn a_check_that_never_answers_hides_its_command_only() {
    let (_dir, mut runtime) = loaded(ALL);
    let started = Instant::now();
    assert!(!runtime.can_run(&id("slow-check"), Some("Note.md")));
    assert!(started.elapsed() < Duration::from_secs(5));
    assert!(runtime.can_run(&id("count-words"), Some("Note.md")));
    assert!(runtime.run(&id("count-words"), note("one"), false).is_ok());
}

#[test]
fn a_plugin_that_cannot_be_loaded_is_reported_and_skipped() {
    let load = |folder: &str, manifest: &str, enabled: &str| {
        let (_dir, vault) = vault_with(folder, manifest);
        let (runtime, errors) = Runtime::load(&vault, &[enabled.to_string()], |_| false);
        assert_eq!(runtime.commands().count(), 0, "{errors:?}");
        errors
    };
    // The manifest names another plugin than its folder.
    assert_eq!(load(ID, &manifest("other", ALL), ID).len(), 1);
    // An API this host does not speak.
    assert_eq!(load(ID, &manifest(ID, r#"{"apiVersion":2}"#), ID).len(), 1);
    // A capability this host does not know is not granted by ignoring it.
    assert_eq!(
        load(ID, &manifest(ID, r#"{"apiVersion":1,"network":true}"#), ID).len(),
        1
    );
    // An Obsidian plugin: a manifest with no `scoria` object.
    assert_eq!(
        load(ID, r#"{"id":"test-guest","name":"Test Guest"}"#, ID).len(),
        1
    );
    // Enabled, and not there; and an id that is a path.
    assert_eq!(load(ID, &manifest(ID, ALL), "missing").len(), 1);
    assert_eq!(load(ID, &manifest(ID, ALL), "../test-guest").len(), 1);
}

#[test]
fn a_component_that_is_not_one_is_reported() {
    let (dir, vault) = vault_with(ID, &manifest(ID, ALL));
    std::fs::write(
        dir.path().join(".obsidian/plugins/test-guest/scoria.wasm"),
        b"not wasm",
    )
    .expect("the file");
    let (runtime, errors) = Runtime::load(&vault, &[ID.to_string()], |_| false);
    assert_eq!(runtime.commands().count(), 0);
    assert_eq!(errors.len(), 1);
}

#[test]
fn a_plugin_claiming_a_reserved_command_is_rejected_whole() {
    let (_dir, vault) = vault_with(ID, &manifest(ID, ALL));
    let (runtime, errors) = Runtime::load(&vault, &[ID.to_string()], |id| id == "test-guest:spin");
    assert_eq!(runtime.commands().count(), 0);
    assert_eq!(errors.len(), 1);
    assert!(errors[0].contains("test-guest:spin"), "{errors:?}");
}
