---
title: Open a vault
description: How to choose a vault in Scoria without a terminal, what happens when it opens, which settings files are read, and what Scoria does and does not write.
---

# Open a vault

A vault is a folder of notes. If you use Obsidian, your vault is the folder you open there,
and Scoria can open the same one.

> **Warning** Back up the vault first. A copy of the folder is enough. If you want to look
> around before using your own notes, choose **Open sandbox vault** in step 3.

## Choose your vault

1. Start Scoria. Its first window has no vault open. (The message at the bottom about passing a
   vault folder is for people starting it from a terminal. You can ignore it.)
2. Click **No vault** at the bottom left, then **Manage vaults...**.
3. Next to **Open folder as vault**, click **Open**, and choose the folder that holds your
   notes. For an Obsidian vault, choose the folder that contains `.obsidian`, not `.obsidian`
   itself. Your computer may hide that folder.

The same window has two other choices:

- **Create new vault** asks for a name and place, then makes a folder with an empty
  `.obsidian` folder inside.
- **Open sandbox vault** opens a practice vault in your computer's temporary folder. Do not
  keep anything there that you need.

Scoria remembers the vaults you open. To open one again, click the vault name (or **No
vault**) at the bottom left and choose it from the list. Starting Scoria while it is already
running brings an open vault's window forward instead.

If you prefer a terminal, give Scoria the folder: `scoria ~/notes`. [The command
line](/docs/install/#command-line) has the rest.

## What happens on open

The window appears first, and the notes fill in as Scoria reads them. The Files list is on the
left. Backlinks, search and the graph are ready once every note has been read.

If the vault has been used in Obsidian, Scoria uses its colors, fonts and keyboard shortcuts
where it supports them. If there is no `.obsidian` folder, it uses default settings.
**Opening a vault changes nothing in it.** Scoria adds the vault to its own list, kept outside
the vault, and keeps recovery copies of the notes you open if File recovery is on.

If a note shows an image from a web address, Scoria downloads that image when it draws it, as
Obsidian does. The site hosting the image sees the request, and there is no setting to turn
this off.

## What Scoria writes

Reading changes no notes. Scoria writes to the vault in these cases:

- **You edit a note.** It is saved two seconds after you stop typing. It is also saved when you
  press `Ctrl + S`, open another note, switch to reading view or close the window.
- **You rename or move something and its links need updating.** Scoria asks before changing
  links in other notes, unless **Automatically update internal links** is on. It is off by
  default. See [managing notes](/docs/app/manage/).
- **You run a command that changes several notes,** such as merging notes or frontmatter
  migration.
- **You create, copy, move or delete something.** That includes pasting an image, recording
  audio, downloading attachments and restoring a recovery copy.
- **You edit a canvas or a base.** Typing in a base's table edits the notes in its rows.
- **You change a setting, shortcut, property type, bookmark, saved layout or graph option.**
  Scoria writes the matching file in `.obsidian`. [Vault files and
  formats](/docs/reference/formats/) lists them.
- **You change tabs or panes.** When you quit, Scoria saves the layout in
  `.obsidian/workspace.json` if it changed.

Exporting also writes a file, where you choose to put it.

When it saves a note, Scoria keeps the kind of line endings the file had, and its byte-order
mark (an invisible marker some programs put at the start of a file). Saving a setting keeps
any settings Scoria does not recognize.

Outside the vault, Scoria's own configuration folder holds the vault list, recovery copies of
notes and canvases, folded headings, the window zoom and the spelling dictionary.
Recovery copies contain the text of your notes, so they are as private as the vault. Scoria
puts no cache or search index in the vault.

| System | Scoria's configuration folder |
|---|---|
| Linux | `~/.config/scoria`, or `scoria` inside `$XDG_CONFIG_HOME` if that is set |
| Windows | `%APPDATA%\scoria` |
| macOS | `~/Library/Application Support/scoria` |

`SCORIA_CONFIG_DIR` replaces that location if you set it.

## Files changed underneath you

You can change the vault in Obsidian, a sync program or another editor while Scoria is open.
Scoria notices and updates the files, links, search and graph. If the open note changed and
you have no unsaved edits in it, Scoria shows the new version at the same scroll position.

If you do have unsaved edits, Scoria keeps them on screen and does not save over the newer
file. It says so at the bottom of the window. Copy your edits somewhere safe before you close
the note, then combine the two versions. The same applies if the file was deleted: Scoria does
not bring it back.

Do not leave the same note open with unsaved edits in two apps. Scoria's check cannot stop
another program from saving over what Scoria has saved.

## Several vaults

Choosing another vault replaces the one in the window. Obsidian opens it in a second window
instead. To have two vaults open at once, start Scoria again from a terminal with the second
vault's folder: `scoria ~/other-notes`. Starting it from the menu brings the open vault
forward. Once there are two windows, each keeps its own vault.

## What gets read from `.obsidian`

This section is for people who edit these files by hand. All of them are optional, and so is
every key in them.

| File | What Scoria takes from it |
|---|---|
| `app.json` | The editor, files and links settings, such as `defaultViewMode`, `newLinkFormat`, `alwaysUpdateLinks`, `trashOption`, `attachmentFolderPath` and `userIgnoreFilters` |
| `appearance.json`, `themes/`, `snippets/` | Base theme, accent color, fonts, font size, and the custom properties from the chosen theme and enabled snippets. The rest of their CSS is ignored |
| `hotkeys.json` | Your key bindings, replacing the defaults command by command |
| `core-plugins.json` | Which core plugins are on (both the modern map and the legacy array shape) |
| `community-plugins.json` | The list, and each plugin's manifest — shown in Settings, not run |
| `types.json`, `bookmarks.json` | Property types and bookmarks |
| `graph.json` | Graph filters, color groups, display settings and forces |
| `switcher.json` | Quick switcher options |
| `command-palette.json` | Pinned commands |
| Other core plugins' files | Options for plugins such as Templates, Daily notes and Canvas. Scoria acts on some of them; [Settings](/docs/settings/) covers this |
| `workspace.json`, `workspaces.json` | Your open tabs and panes, and saved layouts |

Scoria reads the colors and shortcuts before it opens the window. It scans the files and reads
the notes in the background.

## Next

- [Coming from Obsidian](/docs/from-obsidian/) — if the vault is one you use daily.
- [The window](/docs/app/window/) — what you are looking at.
