//! What the canvas's menus hold: the floating row above the selection, the
//! right-click lists, the quick settings and the submenus, as data the view
//! draws and dispatches by id.
//!
//! Every list here is Obsidian 1.14.5's as observed on 2026-10-25
//! (`tools/obsidian-probe/canvas-menus.mjs`; `docs/scoria/Specification.md`,
//! "Observed canvas menu behavior"), row for row and in its groups. A row
//! whose effect was never observed, or that Scoria cannot carry out yet, is
//! listed all the same and marked `not_yet` ([`Entry::not_yet`],
//! [`RowItem::not_yet`]): the view draws it greyed with "not in Scoria yet",
//! the tag the Settings modal puts on what Scoria does not do, and a click on
//! it does nothing. Which rows those are, and why, is said at each list.
//! Separators come from the groups: a list is its groups joined by one
//! separator each, and a group with nothing left in it takes its separator
//! with it.

use crate::{Align, Direction, Scene, GRID_OBSERVED_UP_TO};
use scoria_formats::canvas::{Node, NodeType};
use scoria_formats::FileKind;

/// A button of the floating row: the id the view dispatches, the Lucide
/// icon, the tooltip, and whether it is drawn but not built.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RowItem {
    pub id: &'static str,
    pub icon: &'static str,
    pub label: &'static str,
    /// Obsidian's button, whose effect Scoria does not carry out yet: drawn
    /// greyed, and a click on it does nothing.
    pub not_yet: bool,
}

impl RowItem {
    const fn new(id: &'static str, icon: &'static str, label: &'static str) -> RowItem {
        RowItem {
            id,
            icon,
            label,
            not_yet: false,
        }
    }

    const fn not_built(self) -> RowItem {
        RowItem {
            not_yet: true,
            ..self
        }
    }
}

/// A row of a list: the id the view dispatches and its text. `checked` is
/// Obsidian's `mod-checked`, a check at the row's right. A separator is
/// [`Entry::SEPARATOR`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Entry {
    pub id: &'static str,
    pub label: &'static str,
    pub checked: bool,
    /// Obsidian's row, whose effect Scoria does not carry out yet (most of
    /// them were never observed): drawn greyed, and a click does nothing.
    pub not_yet: bool,
    /// The row opens a submenu rather than doing something itself.
    pub submenu: bool,
}

impl Entry {
    pub const SEPARATOR: Entry = Entry {
        id: "",
        label: "---",
        checked: false,
        not_yet: false,
        submenu: false,
    };

    const fn new(id: &'static str, label: &'static str) -> Entry {
        Entry {
            id,
            label,
            checked: false,
            not_yet: false,
            submenu: false,
        }
    }

    const fn check(id: &'static str, label: &'static str, checked: bool) -> Entry {
        Entry {
            checked,
            ..Entry::new(id, label)
        }
    }

    pub fn is_separator(&self) -> bool {
        self.id.is_empty()
    }
}

/// The floating row's buttons.
pub const REMOVE: RowItem = RowItem::new("remove", "trash-2", "Remove");
pub const SET_COLOR: RowItem = RowItem::new("color", "palette", "Set color");
/// The tooltip is two lines (`aria-label` "Zoom to selection\n(Shift + 2)").
pub const ZOOM: RowItem = RowItem::new("zoom", "maximize", "Zoom to selection\n(Shift + 2)");
pub const EDIT: RowItem = RowItem::new("edit", "pencil", "Edit");
/// *Edit* on a Markdown file card: Obsidian edits the embedded note in the
/// card, which Scoria's file card (a reading view of the note) does not.
pub const EDIT_NOTE: RowItem = RowItem::new("edit-note", "pencil", "Edit").not_built();
pub const LINE_DIRECTION: RowItem = RowItem::new("direction", "arrow-left-right", "Line direction");
pub const REMOVE_LABEL: RowItem = RowItem::new("remove-label", "type", "Remove label");
pub const EDIT_LABEL: RowItem = RowItem::new("edit-label", "pencil", "Edit label");
pub const CREATE_GROUP: RowItem = RowItem::new("group", "layout-template", "Create group");
pub const ALIGN: RowItem = RowItem::new("align", "align-left", "Align");
/// *Set background* on a group: it opens the vault's file suggester, and
/// what a pick writes was not observed (only the suggester's empty state).
pub const SET_BACKGROUND: RowItem =
    RowItem::new("set-background", "image", "Set background").not_built();

/// Whether a node is a file card over a Markdown note.
fn is_note(node: &Node) -> bool {
    node.kind == NodeType::File
        && node
            .file
            .as_deref()
            .is_some_and(|f| FileKind::from_path(f) == FileKind::Markdown)
}

/// The floating row for what is selected, empty when nothing is: the
/// observed table, button for button. Not built: *Edit* on a Markdown file
/// card ([`EDIT_NOTE`]) and *Set background* on a group
/// ([`SET_BACKGROUND`]); a single group's *Align* opens its submenu with
/// every row not built ([`align_list`]). Read-only collapses the row to
/// *Zoom to selection* alone.
pub fn floating_row(scene: &Scene, read_only: bool) -> Vec<RowItem> {
    let nodes = &scene.selection.nodes;
    let edges = &scene.selection.edges;
    if nodes.is_empty() && edges.is_empty() {
        return Vec::new();
    }
    if read_only {
        return vec![ZOOM];
    }
    let mut row = vec![REMOVE, SET_COLOR, ZOOM];
    match (nodes.len(), edges.len()) {
        (1, 0) => match scene.node(&nodes[0]) {
            Some(n) if n.kind == NodeType::Text => row.push(EDIT),
            Some(n) if is_note(n) => row.push(EDIT_NOTE),
            Some(n) if n.kind == NodeType::Group => {
                row.extend([ALIGN, EDIT_LABEL, SET_BACKGROUND]);
            }
            // An image (or any other) file card, a link card.
            _ => {}
        },
        (0, 1) => {
            row.push(LINE_DIRECTION);
            let labelled = scene
                .edge(&edges[0])
                .and_then(|e| e.label.as_deref())
                .is_some_and(|l| !l.is_empty());
            if labelled {
                row.push(REMOVE_LABEL);
            }
            row.push(EDIT_LABEL);
        }
        (0, _) => row.push(LINE_DIRECTION),
        (_, 0) => {
            row.push(CREATE_GROUP);
            row.push(ALIGN);
        }
        // A node and an edge together: the three common buttons only.
        _ => {}
    }
    row
}

/// What a right click landed on, as far as its list is concerned.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Target {
    /// A text card.
    Text,
    /// A file card over a Markdown note.
    Note,
    /// A file card over anything else. Obsidian's image card was observed;
    /// a PDF's or an audio file's was not, and takes the image card's list.
    File,
    /// A web page (`link`) card.
    Link,
    /// A group's label (its body is background).
    Group,
    Edge,
    /// More than one object selected, the right click inside the selection.
    Several,
    Background,
    /// The rectangle a Ctrl+drag drew, with "Show menu" picked.
    Creation,
    /// A connector dropped on empty background.
    Connection,
}

/// What a list depends on besides its target.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct State {
    pub read_only: bool,
    /// The background list's *Undo* is drawn only once something can be
    /// undone.
    pub can_undo: bool,
    pub snap_to_grid: bool,
    pub snap_to_objects: bool,
}

/// One row with what it does to the canvas: read-only drops the rows that
/// edit it.
struct Row {
    entry: Entry,
    edits: bool,
}

impl Row {
    fn not_built(mut self) -> Row {
        self.entry.not_yet = true;
        self
    }

    fn opens_submenu(mut self) -> Row {
        self.entry.submenu = true;
        self
    }
}

const fn view(id: &'static str, label: &'static str) -> Row {
    Row {
        entry: Entry::new(id, label),
        edits: false,
    }
}

const fn edit(id: &'static str, label: &'static str) -> Row {
    Row {
        entry: Entry::new(id, label),
        edits: true,
    }
}

/// The right-click list for `target`, Obsidian's row for row.
///
/// Not built, because what they do from a canvas card was not observed:
/// on a file card *Swap file...*, and on a Markdown one *Edit* (as on the
/// floating row), *Narrow to heading...* and *Narrow to block...*; on a link
/// card *Change URL...* and *Reload page* (Scoria draws the address, not the
/// page, so there is nothing to reload). The file card's file rows are the
/// file menu's own and run as it runs them, *Merge entire file with...* and
/// *Copy path*'s submenu included (that submenu was not opened on a canvas
/// card; it is every other file menu's three rows).
///
/// Read-only was observed on a text card alone, whose list became *Zoom to
/// selection*: every other list drops the rows that edit the canvas the
/// same way.
pub fn context_list(target: Target, state: State) -> Vec<Entry> {
    let groups: Vec<Vec<Row>> = match target {
        Target::Text => vec![
            vec![
                view("zoom", "Zoom to selection"),
                edit("edit", "Edit"),
                edit("convert", "Convert to file..."),
            ],
            vec![edit("remove", "Remove")],
        ],
        Target::Note | Target::File => {
            let note = target == Target::Note;
            let mut canvas = vec![
                view("zoom", "Zoom to selection"),
                edit("swap-file", "Swap file...").not_built(),
            ];
            let mut open = Vec::new();
            let mut action = vec![
                view("rename", "Rename..."),
                view("move", "Move file to..."),
                view("bookmark", "Bookmark..."),
            ];
            if note {
                canvas.extend([
                    edit("edit-note", "Edit").not_built(),
                    edit("narrow-heading", "Narrow to heading...").not_built(),
                    edit("narrow-block", "Narrow to block...").not_built(),
                ]);
                open.push(view("open-tab", "Open in new tab"));
                action.push(view("merge", "Merge entire file with..."));
            }
            open.push(view("open-window", "Open in new window"));
            vec![
                canvas,
                open,
                action,
                vec![
                    view("default-app", "Open in default app"),
                    view("system-explorer", "Show in system explorer"),
                    view("reveal", "Reveal file in navigation"),
                ],
                vec![edit("remove", "Remove")],
                vec![view("copy-path", "Copy path").opens_submenu()],
            ]
        }
        Target::Link => vec![
            vec![
                view("zoom", "Zoom to selection"),
                edit("change-url", "Change URL...").not_built(),
                view("open-link", "Open external link"),
                view("copy-url", "Copy URL"),
                view("reload-page", "Reload page").not_built(),
            ],
            vec![edit("remove", "Remove")],
        ],
        Target::Group => vec![
            vec![
                view("zoom", "Zoom to selection"),
                edit("edit-label", "Edit label"),
            ],
            vec![edit("remove", "Remove")],
        ],
        Target::Edge => vec![
            vec![
                edit("edit-label", "Edit label"),
                view("follow", "Follow connection"),
            ],
            vec![edit("remove", "Remove")],
        ],
        Target::Several => vec![
            vec![
                view("zoom", "Zoom to selection"),
                edit("group", "Create group"),
            ],
            vec![
                edit("cut", "Cut"),
                view("copy", "Copy"),
                edit("paste", "Paste"),
            ],
            vec![edit("remove", "Delete")],
        ],
        Target::Background => {
            let mut history = Vec::new();
            if state.can_undo {
                history.push(edit("undo", "Undo"));
            }
            vec![
                creation_rows(),
                history,
                vec![edit("paste", "Paste")],
                quick_rows(state),
            ]
        }
        Target::Creation => vec![creation_rows()],
        Target::Connection => vec![vec![
            edit("add-card", "Add card"),
            edit("add-note", "Add note from vault"),
        ]],
    };
    join(groups, state.read_only)
}

/// The five rows that make something, the background's and the Ctrl+drag
/// rectangle's alike.
fn creation_rows() -> Vec<Row> {
    vec![
        edit("add-card", "Add card"),
        edit("add-note", "Add note from vault"),
        edit("add-media", "Add media from vault"),
        edit("add-webpage", "Add web page"),
        edit("create-group", "Create group"),
    ]
}

/// The three quick settings rows: the snap rows checked while their
/// setting is on (both are, out of the box), *Read-only* while the view is.
fn quick_rows(state: State) -> Vec<Row> {
    [
        Entry::check("snap-grid", "Snap to grid", state.snap_to_grid),
        Entry::check("snap-objects", "Snap to objects", state.snap_to_objects),
        Entry::check("read-only", "Read-only", state.read_only),
    ]
    .into_iter()
    .map(|entry| Row {
        entry,
        edits: false,
    })
    .collect()
}

/// The menu the gear in the canvas controls opens (`quick-settings`).
pub fn quick_settings(state: State) -> Vec<Entry> {
    join(vec![quick_rows(state)], false)
}

/// *Line direction*'s submenu, the row the selected edges share checked.
pub fn direction_list(current: Option<Direction>) -> Vec<Entry> {
    Direction::ALL
        .into_iter()
        .map(|d| Entry::check(direction_id(d), d.label(), current == Some(d)))
        .collect()
}

/// The id a *Line direction* row dispatches.
pub fn direction_id(d: Direction) -> &'static str {
    match d {
        Direction::Nondirectional => "direction-none",
        Direction::Unidirectional => "direction-one",
        Direction::Bidirectional => "direction-both",
    }
}

/// The *Line direction* row an id names.
pub fn direction_of(id: &str) -> Option<Direction> {
    Direction::ALL.into_iter().find(|d| direction_id(*d) == id)
}

/// The *Align* rows, in Obsidian's order.
const ALIGN_ROWS: [(&str, &str, Align); 13] = [
    ("align-left", "Align left", Align::Left),
    ("align-center", "Align center", Align::Center),
    ("align-right", "Align right", Align::Right),
    ("align-top", "Align top", Align::Top),
    ("align-middle", "Align middle", Align::Middle),
    ("align-bottom", "Align bottom", Align::Bottom),
    ("arrange-row", "Arrange in a row", Align::Row),
    ("arrange-column", "Arrange in a column", Align::Column),
    ("arrange-grid", "Arrange in a grid", Align::Grid),
    (
        "distribute-horizontal",
        "Distribute horizontal spacing",
        Align::DistributeHorizontal,
    ),
    (
        "distribute-vertical",
        "Distribute vertical spacing",
        Align::DistributeVertical,
    ),
    (
        "justify-horizontal",
        "Justify horizontally",
        Align::JustifyHorizontal,
    ),
    (
        "justify-vertical",
        "Justify vertically",
        Align::JustifyVertical,
    ),
];

/// *Align*'s submenu for what is selected: Obsidian's thirteen rows in
/// their five groups, the same thirteen for a single group as for several
/// nodes. Not built: every row on a single group (what they do to a group
/// alone was not observed), and *Arrange in a grid* over more than
/// [`GRID_OBSERVED_UP_TO`] nodes (its shape rule was not observed).
pub fn align_list(scene: &Scene) -> Vec<Entry> {
    let single_group = match scene.selection.nodes.as_slice() {
        [id] => scene.node(id).is_some_and(|n| n.kind == NodeType::Group),
        _ => false,
    };
    let many = scene.selection.nodes.len() > GRID_OBSERVED_UP_TO;
    let row = |i: usize| {
        let (id, label, how) = ALIGN_ROWS[i];
        let row = view(id, label);
        if single_group || (how == Align::Grid && many) {
            row.not_built()
        } else {
            row
        }
    };
    join(
        vec![
            (0..3).map(row).collect(),
            (3..6).map(row).collect(),
            (6..9).map(row).collect(),
            (9..11).map(row).collect(),
            (11..13).map(row).collect(),
        ],
        false,
    )
}

/// The alignment an *Align* row's id names.
pub fn align_of(id: &str) -> Option<Align> {
    ALIGN_ROWS
        .iter()
        .find(|(row, _, _)| *row == id)
        .map(|(_, _, how)| *how)
}

/// *Copy path*'s submenu on a file card: the three rows every file menu's
/// Copy path opens on a file. The view runs each as the file menu does.
pub fn copy_path_list() -> Vec<Entry> {
    vec![
        Entry::new(COPY_PATH_URL, "as Obsidian URL"),
        Entry::new(COPY_PATH_VAULT, "from vault folder"),
        Entry::new(COPY_PATH_SYSTEM, "from system root"),
    ]
}

/// The ids of *Copy path*'s three rows.
pub const COPY_PATH_URL: &str = "copy-path-url";
pub const COPY_PATH_VAULT: &str = "copy-path-vault";
pub const COPY_PATH_SYSTEM: &str = "copy-path-system";

/// The groups joined by one separator each, the empty ones (and, read-only,
/// the rows that edit) dropped first.
fn join(groups: Vec<Vec<Row>>, read_only: bool) -> Vec<Entry> {
    let mut out = Vec::new();
    for group in groups {
        let rows: Vec<Entry> = group
            .into_iter()
            .filter(|row| !(read_only && row.edits))
            .map(|row| row.entry)
            .collect();
        if rows.is_empty() {
            continue;
        }
        if !out.is_empty() {
            out.push(Entry::SEPARATOR);
        }
        out.extend(rows);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Selection;
    use scoria_formats::canvas::{Canvas, Edge, Node};

    /// A list as text: a row not built carries ` ~`, a row with a
    /// submenu ` >`.
    fn labels(list: &[Entry]) -> String {
        list.iter()
            .map(|e| {
                let mut s = e.label.to_string();
                if e.not_yet {
                    s.push_str(" ~");
                }
                if e.submenu {
                    s.push_str(" >");
                }
                s
            })
            .collect::<Vec<_>>()
            .join(" | ")
    }

    const STATE: State = State {
        read_only: false,
        can_undo: true,
        snap_to_grid: true,
        snap_to_objects: true,
    };

    fn scene() -> Scene {
        let mut c = Canvas::default();
        let mut t = Node::new("t", NodeType::Text, 0.0, 0.0, 100.0, 100.0);
        t.text = Some("T".into());
        let mut f = Node::new("f", NodeType::File, 200.0, 0.0, 100.0, 100.0);
        f.file = Some("Plan.md".into());
        let mut i = Node::new("i", NodeType::File, 400.0, 0.0, 100.0, 100.0);
        i.file = Some("rock.png".into());
        let mut l = Node::new("l", NodeType::Link, 600.0, 0.0, 100.0, 100.0);
        l.url = Some("https://example.com".into());
        c.nodes = vec![
            Node::new("g", NodeType::Group, -50.0, -50.0, 900.0, 300.0),
            t,
            f,
            i,
            l,
        ];
        let mut labelled = Edge::new("e1", "t", "f");
        labelled.label = Some("x".into());
        c.edges = vec![labelled, Edge::new("e2", "f", "t")];
        Scene::new(c)
    }

    fn selecting(nodes: &[&str], edges: &[&str]) -> Scene {
        let mut s = scene();
        s.selection = Selection {
            nodes: nodes.iter().map(|s| s.to_string()).collect(),
            edges: edges.iter().map(|s| s.to_string()).collect(),
        };
        s
    }

    /// The floating row as text, a button not built carrying ` ~`.
    fn row_for(nodes: &[&str], edges: &[&str], read_only: bool) -> Vec<String> {
        floating_row(&selecting(nodes, edges), read_only)
            .iter()
            .map(|r| {
                if r.not_yet {
                    format!("{} ~", r.label)
                } else {
                    r.label.to_string()
                }
            })
            .collect()
    }

    #[test]
    fn the_floating_row_follows_the_observed_table() {
        let common = ["Remove", "Set color", "Zoom to selection\n(Shift + 2)"];
        let with = |extra: &[&str]| {
            let mut v: Vec<String> = common.iter().map(|s| s.to_string()).collect();
            v.extend(extra.iter().map(|s| s.to_string()));
            v
        };
        assert_eq!(row_for(&["t"], &[], false), with(&["Edit"]));
        // A Markdown file card's Edit edits the note in the card.
        assert_eq!(row_for(&["f"], &[], false), with(&["Edit ~"]));
        // An image file card and a URL card: the three common buttons.
        assert_eq!(row_for(&["i"], &[], false), with(&[]));
        assert_eq!(row_for(&["l"], &[], false), with(&[]));
        assert_eq!(
            row_for(&["g"], &[], false),
            with(&["Align", "Edit label", "Set background ~"])
        );
        assert_eq!(
            row_for(&[], &["e1"], false),
            with(&["Line direction", "Remove label", "Edit label"])
        );
        assert_eq!(
            row_for(&[], &["e2"], false),
            with(&["Line direction", "Edit label"])
        );
        assert_eq!(
            row_for(&["t", "f"], &[], false),
            with(&["Create group", "Align"])
        );
        assert_eq!(
            row_for(&["g", "t"], &[], false),
            with(&["Create group", "Align"])
        );
        assert_eq!(
            row_for(&[], &["e1", "e2"], false),
            with(&["Line direction"])
        );
        // A node and an edge: no Create group.
        assert_eq!(row_for(&["t"], &["e1"], false), with(&[]));
        assert!(row_for(&[], &[], false).is_empty());
        // Read-only: Zoom to selection alone, whatever is selected.
        for (n, e) in [
            (&["t"][..], &[][..]),
            (&["g"], &[]),
            (&[], &["e1"]),
            (&["t", "f"], &[]),
        ] {
            assert_eq!(row_for(n, e, true), vec!["Zoom to selection\n(Shift + 2)"]);
        }
    }

    #[test]
    fn the_right_click_lists_are_obsidians_row_for_row() {
        let list = |t| labels(&context_list(t, STATE));
        assert_eq!(
            list(Target::Text),
            "Zoom to selection | Edit | Convert to file... | --- | Remove"
        );
        assert_eq!(
            list(Target::Note),
            "Zoom to selection | Swap file... ~ | Edit ~ | Narrow to heading... ~ | \
             Narrow to block... ~ | --- | Open in new tab | Open in new window | --- | \
             Rename... | Move file to... | Bookmark... | Merge entire file with... | --- | \
             Open in default app | Show in system explorer | Reveal file in navigation | --- | \
             Remove | --- | Copy path >"
        );
        // The image card: the note's list without Edit, the two Narrow
        // to..., Open in new tab and Merge entire file with....
        assert_eq!(
            list(Target::File),
            "Zoom to selection | Swap file... ~ | --- | Open in new window | --- | \
             Rename... | Move file to... | Bookmark... | --- | Open in default app | \
             Show in system explorer | Reveal file in navigation | --- | Remove | --- | \
             Copy path >"
        );
        assert_eq!(
            list(Target::Link),
            "Zoom to selection | Change URL... ~ | Open external link | Copy URL | \
             Reload page ~ | --- | Remove"
        );
        assert_eq!(
            list(Target::Group),
            "Zoom to selection | Edit label | --- | Remove"
        );
        assert_eq!(
            list(Target::Edge),
            "Edit label | Follow connection | --- | Remove"
        );
        // No Cut or Copy on a single card; they are the several-objects
        // list's.
        assert_eq!(
            list(Target::Several),
            "Zoom to selection | Create group | --- | Cut | Copy | Paste | --- | Delete"
        );
        assert_eq!(
            list(Target::Background),
            "Add card | Add note from vault | Add media from vault | Add web page | \
             Create group | --- | Undo | --- | Paste | --- | Snap to grid | \
             Snap to objects | Read-only"
        );
        assert_eq!(
            list(Target::Creation),
            "Add card | Add note from vault | Add media from vault | Add web page | \
             Create group"
        );
        assert_eq!(list(Target::Connection), "Add card | Add note from vault");
        // No row anywhere offers card order (`raise_selection` has no home).
        for t in [
            Target::Text,
            Target::Note,
            Target::File,
            Target::Link,
            Target::Group,
            Target::Edge,
            Target::Several,
            Target::Background,
        ] {
            let text = list(t).to_lowercase();
            for word in ["front", "back", "raise", "lower", "order", "layer"] {
                assert!(!text.contains(word), "{t:?}: {word}");
            }
        }
    }

    #[test]
    fn undo_is_drawn_only_once_there_is_something_to_undo() {
        let fresh = State {
            can_undo: false,
            ..STATE
        };
        assert_eq!(
            labels(&context_list(Target::Background, fresh)),
            "Add card | Add note from vault | Add media from vault | Add web page | \
             Create group | --- | Paste | --- | Snap to grid | Snap to objects | Read-only"
        );
    }

    #[test]
    fn the_snap_rows_and_read_only_carry_their_checks() {
        let rows = quick_settings(STATE);
        assert_eq!(
            rows.iter()
                .map(|e| (e.label, e.checked))
                .collect::<Vec<_>>(),
            vec![
                ("Snap to grid", true),
                ("Snap to objects", true),
                ("Read-only", false)
            ]
        );
        let rows = quick_settings(State {
            read_only: true,
            snap_to_grid: false,
            ..STATE
        });
        assert_eq!(
            rows.iter().map(|e| e.checked).collect::<Vec<_>>(),
            vec![false, true, true]
        );
    }

    #[test]
    fn read_only_keeps_only_the_rows_that_do_not_edit() {
        let ro = State {
            read_only: true,
            ..STATE
        };
        let list = |t| labels(&context_list(t, ro));
        // Observed: a text card's list is Zoom to selection alone.
        assert_eq!(list(Target::Text), "Zoom to selection");
        assert_eq!(list(Target::Edge), "Follow connection");
        assert_eq!(list(Target::Several), "Zoom to selection | --- | Copy");
        assert_eq!(list(Target::Group), "Zoom to selection");
        assert_eq!(
            list(Target::Link),
            "Zoom to selection | Open external link | Copy URL | Reload page ~"
        );
        assert_eq!(
            list(Target::Background),
            "Snap to grid | Snap to objects | Read-only"
        );
    }

    #[test]
    fn line_direction_checks_the_current_row() {
        let rows = direction_list(Some(Direction::Unidirectional));
        assert_eq!(
            rows.iter()
                .map(|e| (e.label, e.checked))
                .collect::<Vec<_>>(),
            vec![
                ("Nondirectional", false),
                ("Unidirectional", true),
                ("Bidirectional", false)
            ]
        );
        for d in Direction::ALL {
            assert_eq!(direction_of(direction_id(d)), Some(d));
        }
        assert!(direction_list(None).iter().all(|e| !e.checked));
    }

    #[test]
    fn the_align_submenu_keeps_obsidians_thirteen_rows_and_groups() {
        let three = selecting(&["t", "f", "i"], &[]);
        assert_eq!(
            labels(&align_list(&three)),
            "Align left | Align center | Align right | --- | Align top | Align middle | \
             Align bottom | --- | Arrange in a row | Arrange in a column | \
             Arrange in a grid | --- | Distribute horizontal spacing | \
             Distribute vertical spacing | --- | Justify horizontally | Justify vertically"
        );
        for e in align_list(&three).iter().filter(|e| !e.is_separator()) {
            assert!(align_of(e.id).is_some(), "{}", e.id);
        }
        // Past three nodes the grid's shape is unobserved.
        let four = selecting(&["t", "f", "i", "l"], &[]);
        let not_yet: Vec<&str> = align_list(&four)
            .iter()
            .filter(|e| e.not_yet)
            .map(|e| e.label)
            .collect();
        assert_eq!(not_yet, vec!["Arrange in a grid"]);
        // A single group lists the same thirteen, none of them built.
        let group = align_list(&selecting(&["g"], &[]));
        assert_eq!(
            labels(&group).replace(" ~", ""),
            labels(&align_list(&three))
        );
        assert!(group
            .iter()
            .filter(|e| !e.is_separator())
            .all(|e| e.not_yet));
    }

    #[test]
    fn copy_path_opens_the_file_menus_three_rows() {
        assert_eq!(
            labels(&copy_path_list()),
            "as Obsidian URL | from vault folder | from system root"
        );
    }
}
