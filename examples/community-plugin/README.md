# Scoria community plugins (experimental API 1)

The desktop build enables the `plugins` feature by default. Build Scoria from the repository root using `cargo build -p scoria` (or the project's usual build command). Disable plugin support with `--no-default-features`.

## Build a guest

Install Rust, the wasm32-unknown-unknown target, and wasm-tools (for example via cargo install wasm-tools). From this directory:

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown
wasm-tools component new target/wasm32-unknown-unknown/release/scoria_example_plugin.wasm -o scoria.wasm
```

Copy `manifest.json` and `scoria.wasm` to your vault's configuration folder (normally `.obsidian/plugins/example-plugin/`). Reopen the vault, then open Settings > Community plugins and enable Example Plugin. Open a Markdown note and search the command palette for Example Plugin. Count words reads the active note; append requires an editing leaf and uses normal undo/autosave.

To make your own plugin, copy this example, choose a unique alphanumeric/hyphen/underscore manifest ID matching its folder, and implement the WIT Guest exports. The SDK is `crates/scoria-plugin/wit/plugin.wit` (WIT package scoria:plugin@0.1.0). The manifest's scoria.apiVersion is 1. Declare only the active-note permissions needed. The build output is a WebAssembly component, not a raw core module or native library.

Scoria stores its own enabled IDs in the configuration folder's scoria-community-plugins.json. It does not run Obsidian JS plugins or treat Obsidian's existing enable list as approval. This list is vault-local and can sync, so only use trusted vaults and components. Disable the plugin to unload it. Reopen the vault (or disable and re-enable) after replacing its component. Missing, incompatible, or invalid plugins are reported and skipped. Failed guest runs discard proposed changes. A successful edit goes through the editor rather than direct disk writes.

Command IDs follow upstream's `<plugin-id>:<command-id>` convention (for example, `example-plugin:count-words`). Built-in command IDs and namespaces are reserved, including disabled core plugins. Commands are listed in the palette and support custom hotkeys. The first API supports only active-note read, active-note replacement, and notices. There is no marketplace, network/WASI, arbitrary vault access, custom settings panels, or background execution. Components have memory, size and time limits. A runtime-owned ticker advances epochs every 5 ms; command checks receive two ticks and execution receives twenty ticks, with scheduling jitter possible. A command that runs past its limit, or traps, is reported, and the plugin is started again, so whatever it held in memory is gone. The ticker stops when its runtime is unloaded. The separate enablement file remains a provisional choice until the open questions in `docs/scoria/Plugin SDK.md` are settled. The ABI is experimental; APIs may change.
