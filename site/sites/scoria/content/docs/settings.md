---
title: Settings
description: The Settings window in Scoria — which tabs it shows, where every value comes from in your .obsidian folder, which controls write back to your vault, and which settings actually take effect.
---

# Settings

`Ctrl + ,` (`app:open-settings`) opens Settings. Every value in it is read from your vault's
`.obsidian` folder, so what you see is your real configuration rather than a set of Scoria
defaults.

**Changing a setting saves it.** Most controls write their key when you change them: the
toggles, dropdowns, sliders and text fields, and also the accent color, the three font
families, the installed themes and the CSS snippets. A write merges into the file's own JSON,
so only the key you changed moves and keys Scoria does not know about are left where they are.

A few choices belong to this computer rather than the vault, and are kept in Scoria's own
folder: the window frame style, the custom app icon, the spellcheck languages and the
font size.

A few rows are read-only: the vault name, vault folder, config folder and language, the
pinned commands on the Command palette tab, and the Web viewer's homepage and saved page folder. Scoria does not
download or update community themes; put one in `.obsidian/themes/` and it appears in the
Themes list.

## The tabs

| Tab | Read from |
|---|---|
| General | `app.json` |
| Appearance | `appearance.json` |
| Interface | `app.json`, `appearance.json` |
| Editor | `app.json` |
| Files and links | `app.json` |
| [Hotkeys](/docs/hotkeys/) | `hotkeys.json`, over the command registry |
| Core plugins | `core-plugins.json` |
| Community plugins | `community-plugins.json` and each plugin's `manifest.json` |

Below these, each enabled core plugin that has options gets a tab: Quick switcher, Backlinks,
Canvas, Page preview, Daily notes, Templates, Note composer, Command palette, Unique note
creator and File recovery. Sync and Web viewer have tabs too, but Scoria has neither plugin,
so their settings change nothing in it.

Each row is drawn as Obsidian draws it: a name, a description, and a control showing the
current state. The **General** tab names Obsidian 1.14.4; Scoria has since been checked
against 1.15.

## Which settings actually do something

Showing a setting and honoring it are different things, and the distinction matters. These
are the ones that change how Scoria behaves:

| Setting | Key | Effect |
|---|---|---|
| Default view for new tabs | `defaultViewMode` | Whether a note opens in reading view or editing |
| Live Preview | `livePreview` | Which editing mode a note opens in |
| Strict line breaks | `strictLineBreaks` | Whether a single newline is a line break |
| Readable line length | `readableLineLength` | Soft wrap width while editing |
| Indent using tabs / Tab size | `useTab`, `tabSize` | What `Tab` inserts in a list |
| Smart list indentation | `smartIndentList` | Whether Enter continues a list |
| New link format | `newLinkFormat` | The path shape of a rewritten link |
| Use `[[Wikilinks]]` | `useMarkdownLinks` | The form of links Scoria creates |
| Automatically update internal links | `alwaysUpdateLinks` | Whether a rename rewrites links without asking |
| Default location for new notes | `newFileLocation`, `newFileFolderPath` | Where a new note lands |
| Always focus new tabs | `focusNewTab` | Whether a tab a link, a Files row or **Open in new tab** opens becomes the active one, or waits behind it |
| Show tab title bar | `showViewHeader` (`appearance.json`) | Whether each tab draws its header (back, forward, title, mode switch) |
| Deleted files | `trashOption` | System trash, `.trash/`, or outright |
| Confirm file deletion | `promptDelete` | Whether deleting asks |
| Show all file types | `showUnsupportedFiles` | Whether unknown kinds appear in Files |
| Base color scheme, accent color | `theme`, `accentColor` | The window's colors |
| Themes, CSS snippets | `cssTheme`, `enabledCssSnippets` | The custom properties they set, such as colors; their other rules are ignored |
| Fonts | `interfaceFontFamily`, `textFontFamily`, `monospaceFontFamily` | Typography |
| Font size | `baseFontSize` | The text size. It is only the starting size, and the one you set is kept in [Scoria's own folder](/docs/app/window/) |
| Zoom level | none: kept with the window | The vault window's zoom, the one **Zoom in**, **Zoom out** and **Reset zoom** set, shown as a percentage from 63% to 173%; kept in [Scoria's own folder](/docs/app/window/), as Obsidian keeps it outside the vault |

So are auto-pairing of brackets and of Markdown (`autoPairBrackets`, `autoPairMarkdown`),
which take effect on the next keystroke without reopening the note.

**Line numbers** (`showLineNumber`), **Indentation guides** (`showIndentGuide`) and
**Right-to-left** (`rightToLeft`) are acted on as soon as they change: the gutter takes its width
out of the text, the guides follow the caret's list item, and the gutter moves to the right.
A line's own direction comes from its first letter, Hebrew or Arabic making it run right to
left, whatever the setting says; that is Obsidian's behavior too.

**Excluded files** (`userIgnoreFilters`) opens a page of its own, as in Obsidian 1.15: one row
per rule with a × to delete it, and a + that asks for a folder (picked from the vault's
folders) or any text. A rule is a path prefix (`Archive/`) or, between slashes, a regular
expression (`/daily-.*/`), and neither cares about case. Excluded files disappear from search,
the graph, unlinked mentions, the Tags pane's counts and Bases, and come last, muted, in the
quick switcher and link autocompletion; links to them still resolve and linked mentions still
list them. Deleting the last rule writes `null`, as Obsidian does.

**Ribbon menu configuration** is drawn but its page is not yet: rearranging and removing
ribbon buttons there is Obsidian's only, though Scoria hides the buttons it lists as removed
(`left-ribbon` in `workspace.json`). **Open settings in new window** writes
`settingsPopoutWindow` for Obsidian; Scoria always opens Settings in a window of its own,
which is that setting turned on, and does not yet offer it embedded in the vault window.

A few settings are **shown but not yet acted on**. They are read from your configuration and displayed
truthfully, and changing one still writes the key for Obsidian to honor; the behavior behind
them is not implemented here. Each such row says so on its own line — "not in Scoria yet", or
"on restart" for the window frame style and, on Linux, the custom app icon — so you can tell
which is which without leaving the window. Inline title, fold heading and fold indent are
acted on. The **Core plugins** rows say "not in Scoria yet" although most of them do
something; see [below](#core-and-community-plugins).

A tab opened from a link goes right after the one you are in, as in Obsidian. With **Always
focus new tabs** off it opens behind it and the keyboard stays where it was; the quick
switcher's and **New tab**'s tabs always come to the front, which is what Obsidian does too.

## Plugin tabs

The **Template file location** rows of Daily notes, Note composer and Unique note creator are
file pickers, as in Obsidian: a click lists the vault's notes (every file, for the Unique note
creator) under a **Search...** box, in Obsidian's order — a note made, moved or renamed
since the vault opened first in its folder; type to filter, then `Enter` or a click picks, and the path
is stored with its extension. The × clears it, and a path naming no file is marked with a
question-mark icon. You can also type a full path with its `.md`, such as
`folder/note.md`.

The **Canvas** tab's settings are acted on, and a change reaches an open canvas at
once: where a new canvas goes, what the mouse wheel and `Ctrl` + drag do, when card names show,
snapping to the grid and to other cards, and the zoom at which card content is hidden. *Add
web page* does nothing as a `Ctrl` + drag choice, because Scoria cannot make web page cards.

File recovery's **View** opens the snapshots with no file chosen, over the main window, since
Scoria's Settings is a window of its own. **Clear** asks first, as Obsidian does, and then
deletes every snapshot Scoria keeps for the vault ("Local history cleared."). Only a click on
**Clear** answers it; `Enter` does not, in either app.

## Core and community plugins

The **Core plugins** tab shows which of Obsidian's core plugins your vault has enabled,
reading both the modern map shape and the legacy array shape of `core-plugins.json`. Turning
one off removes its commands, with their hotkeys, its ribbon button, its tab in Settings and
its tab in the sidebar: Files, Search, Bookmarks and the right-hand panes. Page preview, File
recovery, Slash commands and the backlinks at the bottom of notes stop too. All but Slash
commands are still marked "not in Scoria yet" in this tab; that label is out of date.

The **Community plugins** tab lists your installed plugins, read from
`community-plugins.json` and each plugin's manifest — name, version, author, description.

> **Note** Community plugins are **listed, not run**. They are JavaScript written against an
> Electron application; Scoria is a native binary and cannot execute them. A native plugin
> interface of Scoria's own is the last planned phase. See [Obsidian
> compatibility](/docs/reference/compatibility/).

A plugin folder holding a `scoria.wasm` is one of [Scoria's own plugins](/docs/plugins/), an
experiment in builds from source: its row has a working toggle and says what the plugin may do.

## Not shown

Some settings are absent rather than disabled, because the specification does not yet record
the `app.json` key behind them — and inventing a key would be worse than omitting the row.
These include: the default file to open, deleting attachments with their note, Mermaid
support, and URI callbacks. Obsidian's Keychain tab is also not shown.

## Unknown keys are safe

Every config reader carries unrecognised keys through untouched, and a write merges the one
changed key into the file's own JSON rather than re-serialising the file. A setting written
by a newer Obsidian than the specification covers is read, kept, and still there afterwards.
That is the property that had to hold before Settings was allowed to write at all, and a
test walks every control to check it.

## Next

- [Hotkeys](/docs/hotkeys/)
- [Vault files and formats](/docs/reference/formats/)
