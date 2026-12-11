---
title: Coming from Obsidian
description: What carries over from Obsidian to Scoria, what you will miss, how to try Scoria on a vault you care about without risking it, and how to run both apps on the same folder.
---

# Coming from Obsidian

There is nothing to migrate. Scoria opens the folder you already use in Obsidian, reads its
settings and leaves your notes where they are. You can use both apps on the same vault, and
stop using Scoria whenever you like.

Back up the vault first, then follow [Trying it without risk](#trying-it-without-risk).

## What carries over, with no work

| Your | In Scoria |
|---|---|
| Notes and folders | The same files, names and folders |
| Links, embeds and aliases | Work by Obsidian's rules, including which note opens when two share a name |
| Tags | Tags in the text and in the `tags` property count together, and capital letters do not matter |
| Properties | Shown in your notes, and editable in Live Preview or the File properties pane |
| Images, PDFs and audio | Open in a tab or inside a note. A video shows a card that opens it in your usual video player |
| Keyboard shortcuts | Yours are used for every command Scoria has. A few commands are missing; see [commands](/docs/reference/commands/#the-ones-that-do-not-run) |
| Appearance | Light or dark, accent color, fonts and size. Themes and snippets work only in part, so the vault may look different |
| Bookmarks | Shown in the Bookmarks pane and saved where Obsidian keeps them |
| Open tabs and panes | Restored where Scoria has a matching pane, and saved for Obsidian to read |
| Canvases | Open in a canvas view you can edit, and save in Obsidian's format |
| Bases | Open as a table, cards, list or kanban. Typing in a table edits your notes — see [formats](/docs/reference/formats/#bases) |
| Graph options | Filters, color groups, display and forces |
| Other settings | Scoria acts on most of them. A row marked "not in Scoria yet" is saved for Obsidian but does nothing in Scoria. See [Settings](/docs/settings/) |

## What you will miss

Read this before you make Scoria your everyday app.

- **Community plugins.** They cannot run in Scoria, and running them is not planned. If you
  rely on Dataview or Templater, keep using Obsidian for that work. Scoria lists the plugins
  you have installed but does not run them.
- **Parts of some themes.** Scoria uses a theme's colors, sizes and other values that match its
  own. It ignores the theme's layout and other CSS rules. It cannot download themes.
- **Some math.** Most formulas look the same. A command that only Obsidian's MathJax
  understands shows the formula's source in red. See
  [tables, code and math](/docs/format/code-math/).
- **Some HTML in notes.** Common tags work. Embedded web pages (`<iframe>`) and forms do not.
- **Video inside notes, and the Web viewer.** Videos open in another program, and there is no
  Web viewer.
- **Code highlighting in rarer languages.** 85 languages are highlighted, fewer than in
  Obsidian.
- **Switching to a second vault in its own window.** Choosing another vault replaces the one
  in the window. [Several vaults](/docs/open-a-vault/#several-vaults) says how to have two open.

This is a summary. [What differs from Obsidian](/docs/reference/differences/) has the full
list.

## Trying it without risk

No app can promise that nothing will go wrong, so start with a backup. A copy of the vault
folder, kept somewhere else, is enough. Sync is not a backup, because it can copy a mistake to
your other devices.

1. **Edit a copy.** Copy a few notes you know well to a new folder. Include some with
   properties, tables, or line endings from another system. [Open that
   folder](/docs/open-a-vault/) in Scoria and edit them. Then open it in Obsidian and check
   that only your edits changed.

2. **Read your real vault.** Browsing changes no notes. Scoria can save your open tabs and panes
   when you quit, in `.obsidian/workspace.json`. It also keeps recovery copies of the notes you
   open, outside the vault, if File recovery is on. Web images in your notes are downloaded
   when they appear.

3. **Edit your real vault, with a current backup.** Check your first edits in Obsidian. If you
   use git, `git diff` shows what changed. If something changed that you did not change, please
   [report it](https://github.com/ragtux/scoria/issues). Remove anything private from the
   report first.

> **Warning** Scoria passed its editing test on 9 November 2026: a week of use in both Scoria
> and Obsidian, with the vault's files compared as it went. The comparison found no unexplained
> changes, only people's edits and a few rewrites by the apps that were checked and
> understood. The week also found bugs, which were fixed. It was one vault and one week, so
> keep a backup even if you only make small edits.

A separate comparison of Obsidian's core plugins, side by side on the same vault, passed on
11 December 2026. What it found and did not fix is on [what differs](/docs/reference/differences/).

## Running both on one folder

You can have both apps open on the same vault. Two things to know:

- **Scoria notices changes.** When you save a note in Obsidian, Scoria updates it. If that note
  is open in Scoria with no unsaved edits, the new version appears at the same scroll position.
- **Edit each note in one app at a time.** Both apps save automatically. If a note changes on
  disk while you have unsaved edits in Scoria, Scoria does not save over the newer file. It
  keeps your edits on screen, and you choose what to keep. It cannot control what Obsidian
  saves, so this does not protect every edit.

If a note looks different, or a link opens a different note, check [what
differs](/docs/reference/differences/) first. If it is not listed, please
[report it](https://github.com/ragtux/scoria/issues).

## Things that will feel different

- **The window opens before your notes are ready.** Scoria reads the vault in the background.
  Backlinks and the graph are ready when it finishes.
- **One vault per main window.** You can still move a tab to a window of its own with *Move to
  new window*. These windows reopen next time. See [the
  window](/docs/app/window/#popout-windows).
- **Tabs work much as they do in Obsidian.** `Ctrl + T` opens a tab. You can split the window,
  drag tabs between groups and stack tabs. On Linux with Wayland, a tab cannot be dragged to
  another window. `Ctrl + Alt + ←` and `→` go back and forward.
- **Some names and steps differ.** For example, New note asks for a name first, where Obsidian
  creates *Untitled*. The default font and accent color are Scoria's own.
- **Settings are saved differently.** Scoria changes the setting you edit and keeps the values
  of the others. Obsidian rewrites the whole settings file.

## Next

- [The window](/docs/app/window/) — a tour of what you are looking at.
- [Reading view](/docs/app/reading-view/) — what is drawn and what is not.
- [Obsidian compatibility](/docs/reference/compatibility/) — the technical details and test results.
