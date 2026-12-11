//! Experimental capability-limited component host. No WASI, direct guest
//! filesystem access, network, subprocesses or native artifact loading.
use scoria_vault::Vault;
use serde::Deserialize;
use std::{
    collections::BTreeMap, fs::File, io::Read, path::Path, sync::mpsc, thread, time::Duration,
};
use wasmtime::component::{Component, HasSelf, Linker};
use wasmtime::{Config, Engine, Store, StoreLimits, StoreLimitsBuilder};

wasmtime::component::bindgen!({ world: "plugin", path: "wit" });

const EPOCH_TICK: Duration = Duration::from_millis(5);
// Relative epochs, not exact wall-clock deadlines: scheduling can add jitter.
const CHECK_EPOCHS: u64 = 2;
const RUN_EPOCHS: u64 = 20;
const MAX_COMPONENT: usize = 8 * 1024 * 1024;
const MAX_NOTE: usize = 2 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Permissions {
    pub api_version: u32,
    #[serde(default)]
    pub read_active_note: bool,
    #[serde(default)]
    pub write_active_note: bool,
}
#[derive(Deserialize)]
struct Manifest {
    id: String,
    name: String,
    scoria: Permissions,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn bounded_file(path: &Path, limit: usize) -> Result<Vec<u8>, String> {
    let meta = std::fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > limit as u64 {
        return Err("plugin file is not regular or exceeds its size limit".into());
    }
    let mut bytes = Vec::new();
    File::open(path)
        .map_err(|e| e.to_string())?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > limit {
        return Err("plugin file exceeds its size limit".into());
    }
    Ok(bytes)
}

struct Host {
    permissions: Permissions,
    limits: StoreLimits,
    active: Option<(String, String)>,
    editable: bool,
    changed: Option<String>,
    notices: Vec<String>,
    running: bool,
}
impl Host {
    fn new(permissions: Permissions) -> Self {
        Self {
            permissions,
            limits: StoreLimitsBuilder::new()
                .memory_size(32 * 1024 * 1024)
                .table_elements(10_000)
                .instances(16)
                .tables(16)
                .memories(16)
                .build(),
            active: None,
            editable: false,
            changed: None,
            notices: Vec::new(),
            running: false,
        }
    }
    fn clear(&mut self) {
        self.active = None;
        self.editable = false;
        self.changed = None;
        self.notices.clear();
        self.running = false;
    }
}
impl scoria::plugin::types::Host for Host {}
impl scoria::plugin::vault::Host for Host {
    fn read(&mut self, path: String) -> Result<String, String> {
        if !self.running || !self.permissions.read_active_note {
            return Err("active-note read permission denied".into());
        }
        let (active_path, text) = self.active.as_ref().ok_or("no active Markdown note")?;
        if path != *active_path {
            return Err("only the active note is accessible".into());
        }
        Ok(self.changed.as_ref().unwrap_or(text).clone())
    }
    fn modify(&mut self, path: String, text: String) -> Result<(), String> {
        if !self.running || !self.permissions.write_active_note || !self.editable {
            return Err("active-note write permission denied or editor is not editable".into());
        }
        if self
            .active
            .as_ref()
            .is_none_or(|(active_path, _)| path != *active_path)
        {
            return Err("only the active note is accessible".into());
        }
        if text.len() > MAX_NOTE || text.contains('\r') || text.contains('\0') {
            return Err("invalid note replacement (use LF text within 2 MiB)".into());
        }
        self.changed = Some(text);
        Ok(())
    }
}
impl scoria::plugin::workspace::Host for Host {
    fn notice(&mut self, message: String) {
        if self.running && self.notices.len() < 8 && message.len() <= 4096 {
            self.notices.push(message);
        }
    }
}
#[derive(Clone, Debug)]
pub struct RegisteredCommand {
    pub id: String,
    pub name: String,
    guest_id: String,
    has_check: bool,
}
#[derive(Debug, Default)]
pub struct Outcome {
    pub replacement: Option<String>,
    pub notices: Vec<String>,
}
struct Loaded {
    /// The linked component and what its manifest was granted, kept to
    /// start it again after a trap.
    pre: PluginPre<Host>,
    permissions: Permissions,
    instance: Plugin,
    store: Store<Host>,
    commands: Vec<RegisteredCommand>,
}
// One ticker per loaded runtime, not per plugin. Dropping the runtime stops
// its ticker, including when a vault closes or plugins are reloaded.
struct EpochTicker {
    stop: mpsc::Sender<()>,
    thread: Option<thread::JoinHandle<()>>,
}
impl EpochTicker {
    fn start(engine: &Engine) -> Result<Self, String> {
        let (stop, receive) = mpsc::channel();
        let engine = engine.clone();
        let thread = thread::Builder::new()
            .name("scoria-plugin-epoch".into())
            .spawn(move || {
                while let Err(mpsc::RecvTimeoutError::Timeout) = receive.recv_timeout(EPOCH_TICK) {
                    engine.increment_epoch();
                }
            })
            .map_err(|error| error.to_string())?;
        Ok(Self {
            stop,
            thread: Some(thread),
        })
    }
}
impl Drop for EpochTicker {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

#[derive(Default)]
pub struct Runtime {
    plugins: BTreeMap<String, Loaded>,
    _ticker: Option<EpochTicker>,
}

/// The budget of one call into a guest: a number of the ticker's epochs.
/// Time is the only budget. Fuel was tried beside it and ran out on an
/// ordinary command over a 200 KB note in well under a millisecond.
fn arm(store: &mut Store<Host>, epochs: u64) {
    store.set_epoch_deadline(epochs);
}

/// A store and an instance of a plugin, as new: what loading makes, and what
/// a trap is answered with, because a component that trapped cannot be
/// entered again.
fn instantiate(
    engine: &Engine,
    pre: &PluginPre<Host>,
    permissions: Permissions,
) -> Result<(Plugin, Store<Host>), String> {
    let mut store = Store::new(engine, Host::new(permissions));
    store.limiter(|host| &mut host.limits);
    store.epoch_deadline_trap();
    arm(&mut store, RUN_EPOCHS);
    let instance = pre.instantiate(&mut store).map_err(|e| e.to_string())?;
    Ok((instance, store))
}

/// What a call that did not come back says to the user.
fn failure(error: &wasmtime::Error) -> String {
    match error.downcast_ref::<wasmtime::Trap>() {
        Some(wasmtime::Trap::Interrupt) => "the command ran past its time limit".into(),
        Some(trap) => format!("the plugin stopped: {trap}"),
        None => format!("the plugin stopped: {}", error.root_cause()),
    }
}

fn command_id(plugin: &str, command: &str) -> String {
    format!("{plugin}:{command}")
}

fn engine() -> Result<Engine, String> {
    let mut config = Config::new();
    config.epoch_interruption(true);
    Engine::new(&config).map_err(|e| e.to_string())
}
fn load_one(engine: &Engine, vault: &Vault, id: &str) -> Result<Loaded, String> {
    if !valid_id(id) {
        return Err("invalid plugin id".into());
    }
    let folder = format!("{}/plugins/{id}", vault.config_dir());
    let manifest_path = vault
        .write_path(&format!("{folder}/manifest.json"))
        .map_err(|e| e.to_string())?;
    let manifest: Manifest = serde_json::from_slice(&bounded_file(&manifest_path, 64 * 1024)?)
        .map_err(|e| e.to_string())?;
    if manifest.id != id
        || manifest.scoria.api_version != 1
        || manifest.name.is_empty()
        || manifest.name.len() > 128
    {
        return Err("invalid manifest id, name, or unsupported Scoria API version".into());
    }
    let path = vault
        .write_path(&format!("{folder}/scoria.wasm"))
        .map_err(|e| e.to_string())?;
    let component =
        Component::new(engine, bounded_file(&path, MAX_COMPONENT)?).map_err(|e| e.to_string())?;
    let mut linker = Linker::<Host>::new(engine);
    Plugin::add_to_linker::<Host, HasSelf<Host>>(&mut linker, |host| host)
        .map_err(|e| e.to_string())?;
    let pre = PluginPre::new(
        linker
            .instantiate_pre(&component)
            .map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let (instance, mut store) = instantiate(engine, &pre, manifest.scoria.clone())?;
    arm(&mut store, RUN_EPOCHS);
    let guest_commands = instance
        .call_commands(&mut store)
        .map_err(|e| e.to_string())?;
    if guest_commands.len() > 64 {
        return Err("too many plugin commands".into());
    }
    let mut commands: Vec<RegisteredCommand> = Vec::new();
    for c in guest_commands {
        if !valid_id(&c.id)
            || c.name.trim().is_empty()
            || c.name.len() > 128
            || commands.iter().any(|old| old.guest_id == c.id)
        {
            return Err("invalid or duplicate plugin command".into());
        }
        commands.push(RegisteredCommand {
            id: command_id(id, &c.id),
            name: format!("{}: {}", manifest.name, c.name),
            guest_id: c.id,
            has_check: c.has_check,
        });
    }
    Ok(Loaded {
        pre,
        permissions: manifest.scoria,
        instance,
        store,
        commands,
    })
}
impl Loaded {
    /// Starts the plugin again after a trap, so one command that failed does
    /// not take the plugin's others with it. The commands stay as they were
    /// registered; whatever the guest held in memory is gone.
    fn restart(&mut self) {
        let engine = self.store.engine().clone();
        if let Ok((instance, store)) = instantiate(&engine, &self.pre, self.permissions.clone()) {
            self.instance = instance;
            self.store = store;
        }
    }
}
impl Runtime {
    pub fn load(
        vault: &Vault,
        enabled: &[String],
        reserved: impl Fn(&str) -> bool,
    ) -> (Self, Vec<String>) {
        let mut runtime = Self::default();
        let mut errors = Vec::new();
        if enabled.is_empty() {
            return (runtime, errors);
        }
        let engine = match engine() {
            Ok(engine) => engine,
            Err(error) => return (runtime, vec![error]),
        };
        runtime._ticker = match EpochTicker::start(&engine) {
            Ok(ticker) => Some(ticker),
            Err(error) => return (runtime, vec![error]),
        };
        if enabled.len() > 32 {
            errors.push("Only the first 32 enabled plugins will be loaded".into());
        }
        for id in enabled.iter().take(32) {
            if runtime.plugins.contains_key(id) {
                continue;
            }
            match load_one(&engine, vault, id) {
                Ok(plugin) => {
                    if let Some(command) = plugin.commands.iter().find(|c| reserved(&c.id)) {
                        errors.push(format!("{id}: reserved command id {}", command.id));
                    } else {
                        runtime.plugins.insert(id.clone(), plugin);
                    }
                }
                Err(error) => errors.push(format!("{id}: {error}")),
            }
        }
        (runtime, errors)
    }
    pub fn commands(&self) -> impl Iterator<Item = &RegisteredCommand> {
        self.plugins.values().flat_map(|p| p.commands.iter())
    }
    pub fn contains_command(&self, id: &str) -> bool {
        id.split_once(':')
            .and_then(|(plugin_id, _)| self.plugins.get(plugin_id))
            .is_some_and(|plugin| plugin.commands.iter().any(|command| command.id == id))
    }
    fn find(&mut self, id: &str) -> Option<(&mut Loaded, RegisteredCommand)> {
        let (plugin_id, _) = id.split_once(':')?;
        let plugin = self.plugins.get_mut(plugin_id)?;
        let command = plugin.commands.iter().find(|c| c.id == id)?.clone();
        Some((plugin, command))
    }
    pub fn can_run(&mut self, id: &str, active: Option<&str>) -> bool {
        let Some((p, c)) = self.find(id) else {
            return false;
        };
        if !c.has_check {
            return true;
        }
        p.store.data_mut().clear();
        arm(&mut p.store, CHECK_EPOCHS);
        match p.instance.call_check(&mut p.store, &c.guest_id, active) {
            Ok(answer) => answer,
            Err(_) => {
                p.restart();
                false
            }
        }
    }
    pub fn run(
        &mut self,
        id: &str,
        active: Option<(String, String)>,
        editable: bool,
    ) -> Result<Outcome, String> {
        let active = active.filter(|(_, text)| text.len() <= MAX_NOTE);
        let active_path = active.as_ref().map(|(path, _)| path.clone());
        if !self.can_run(id, active_path.as_deref()) {
            return Err("plugin command is unavailable".into());
        }
        let (p, c) = self.find(id).ok_or("plugin command is not loaded")?;
        arm(&mut p.store, RUN_EPOCHS);
        let host = p.store.data_mut();
        host.clear();
        host.active = active;
        host.editable = editable;
        host.running = true;
        let result = p
            .instance
            .call_run(&mut p.store, &c.guest_id, active_path.as_deref());
        let host = p.store.data_mut();
        let outcome = Outcome {
            replacement: host.changed.take(),
            notices: std::mem::take(&mut host.notices),
        };
        host.clear();
        match result {
            Ok(answer) => answer?,
            Err(error) => {
                p.restart();
                return Err(failure(&error));
            }
        }
        Ok(outcome)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use scoria::plugin::vault::Host as _;
    #[test]
    fn command_ids_match_the_sdk_contract() {
        assert_eq!(
            command_id("example-plugin", "count-words"),
            "example-plugin:count-words"
        );
        assert!(!Runtime::default().contains_command("example-plugin:count-words"));
    }
    #[test]
    fn epoch_ticker_can_start_and_stop() {
        let engine = engine().unwrap();
        let ticker = EpochTicker::start(&engine).unwrap();
        drop(ticker);
    }
    #[test]
    fn active_note_only_and_permissions() {
        let mut host = Host::new(Permissions {
            api_version: 1,
            read_active_note: true,
            write_active_note: true,
        });
        host.active = Some(("Note.md".into(), "hello".into()));
        assert!(host.read("Note.md".into()).is_err());
        host.running = true;
        assert_eq!(host.read("Note.md".into()).unwrap(), "hello");
        assert!(host.read("../secret".into()).is_err());
        assert!(host.modify("Note.md".into(), "new".into()).is_err());
        host.editable = true;
        assert!(host.modify("other.md".into(), "new".into()).is_err());
        host.modify("Note.md".into(), "new".into()).unwrap();
        assert_eq!(host.read("Note.md".into()).unwrap(), "new");
        host.clear();
        assert!(host.read("Note.md".into()).is_err());
    }
    #[test]
    fn rejects_unsafe_ids_and_undeclared_capabilities() {
        for id in ["", "..", "a/b", "a\\b", "a:b"] {
            assert!(!valid_id(id));
        }
        assert!(valid_id("word-count"));
        let mut host = Host::new(Permissions {
            api_version: 1,
            read_active_note: false,
            write_active_note: false,
        });
        host.active = Some(("Note.md".into(), "hello".into()));
        host.running = true;
        host.editable = true;
        assert!(host.read("Note.md".into()).is_err());
        assert!(host.modify("Note.md".into(), "new".into()).is_err());
    }
}
