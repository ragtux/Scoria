//! What the canvas's menus hold: the floating row above the selection, the
//! right-click lists, the quick settings and the two submenus, as data the
//! view draws and dispatches by id.
//!
//! Every list here is Obsidian 1.14.5's as observed on 2026-10-25
//! (`tools/obsidian-probe/canvas-menus.mjs`; `docs/scoria/Specification.md`,
//! "Observed canvas menu behavior"), **minus the rows Scoria cannot carry
//! out**. A row is left out rather than drawn dead, the rule the file menu
//! keeps; what is left out, and why, is listed at each list. Separators come
//! from the groups: a list is its groups joined by one separator each, and
//! a group with nothing left in it takes its separator with it.

use crate::{Align, Direction, Scene};
use scoria_formats::canvas::NodeType;

/// A button of the floating row: the id the view dispatches, the Lucide
/// icon, and the tooltip.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RowItem {
    pub id: &'static str,
    pub icon: &'static str,
    pub label: &'static str,
}

/// A row of a list: the id the view dispatches and its text. `checked` is
/// Obsidian's `mod-checked`, a check at the row's right. A separator is
/// [`Entry::SEPARATOR`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Entry {
    pub id: &'static str,
    pub label: &'static str,
    pub checked: bool,
}

impl Entry {
    pub const SEPARATOR: Entry = Entry {
        id: "",
        label: "---",
        checked: false,
    };

    const fn new(id: &'static str, label: &'static str) -> Entry {
        Entry {
            id,
            label,
            checked: false,
        }
    }

    const fn check(id: &'static str, label: &'static str, checked: bool) -> Entry {
        Entry { id, label, checked }
    }

    pub fn is_separator(&self) -> bool {
        self.id.is_empty()
    }
}

/// The floating row's buttons.
pub const REMOVE: RowItem = RowItem {
    id: "remove",
    icon: "trash-2",
    label: "Remove",
};
pub const SET_COLOR: RowItem = RowItem {
    id: "color",
    icon: "palette",
    label: "Set color",
};
/// The tooltip is two lines (`aria-label` "Zoom to selection\n(Shift + 2)").
pub const ZOOM: RowItem = RowItem {
    id: "zoom",
    icon: "maximize",
    label: "Zoom to selection\n(Shift + 2)",
};
pub const EDIT: RowItem = RowItem {
    id: "edit",
    icon: "pencil",
    label: "Edit",
};
pub const LINE_DIRECTION: RowItem = RowItem {
    id: "direction",
    icon: "arrow-left-right",
    label: "Line direction",
};
pub const REMOVE_LABEL: RowItem = RowItem {
    id: "remove-label",
    icon: "type",
    label: "Remove label",
};
pub const EDIT_LABEL: RowItem = RowItem {
    id: "edit-label",
    icon: "pencil",
    label: "Edit label",
};
pub const CREATE_GROUP: RowItem = RowItem {
    id: "group",
    icon: "layout-template",
    label: "Create group",
};
pub const ALIGN: RowItem = RowItem {
    id: "align",
    icon: "align-left",
    label: "Align",
};

/// The floating row for what is selected, empty when nothing is.
///
/// Observed rows Scoria leaves out: *Edit* on a Markdown file card (Scoria
/// does not edit an embedded note in place), and on a group *Align* (what
/// it does to a group alone was not observed) and *Set background* (what
/// its file suggester writes was not observed). Read-only collapses the row
/// to *Zoom to selection* alone.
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
        (1, 0) => match scene.node(&nodes[0]).map(|n| n.kind) {
            Some(NodeType::Text) => row.push(EDIT),
            Some(NodeType::Group) => row.push(EDIT_LABEL),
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
struct Row(Entry, bool);

const fn view(id: &'static str, label: &'static str) -> Row {
    Row(Entry::new(id, label), false)
}

const fn edit(id: &'static str, label: &'static str) -> Row {
    Row(Entry::new(id, label), true)
}

/// The right-click list for `target`.
///
/// Observed rows Scoria leaves out: on a file card *Swap file...*, *Narrow
/// to heading...*, *Narrow to block...*, *Merge entire file with...* and
/// *Copy path* (what each does from a canvas card was not observed) and
/// *Edit* (as on the floating row); on a link card *Change URL...* (not
/// observed) and *Reload page* (Scoria draws the address, not the page);
/// on the background and the Ctrl+drag rectangle *Add web page* (the "Enter
/// URL" prompt's contents were not observed), and on the background *Create
/// group* (where the group goes with nothing selected was not observed).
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
            let mut open = Vec::new();
            if note {
                open.push(view("open-tab", "Open in new tab"));
            }
            open.push(view("open-window", "Open in new window"));
            vec![
                vec![view("zoom", "Zoom to selection")],
                open,
                vec![
                    view("rename", "Rename..."),
                    view("move", "Move file to..."),
                    view("bookmark", "Bookmark..."),
                ],
                vec![
                    view("default-app", "Open in default app"),
                    view("system-explorer", "Show in system explorer"),
                    view("reveal", "Reveal file in navigation"),
                ],
                vec![edit("remove", "Remove")],
            ]
        }
        Target::Link => vec![
            vec![
                view("zoom", "Zoom to selection"),
                view("open-link", "Open external link"),
                view("copy-url", "Copy URL"),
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
                vec![
                    edit("add-card", "Add card"),
                    edit("add-note", "Add note from vault"),
                    edit("add-media", "Add media from vault"),
                ],
                history,
                vec![edit("paste", "Paste")],
                quick_rows(state),
            ]
        }
        Target::Creation => vec![vec![
            edit("add-card", "Add card"),
            edit("add-note", "Add note from vault"),
            edit("add-media", "Add media from vault"),
            edit("create-group", "Create group"),
        ]],
        Target::Connection => vec![vec![
            edit("add-card", "Add card"),
            edit("add-note", "Add note from vault"),
        ]],
    };
    join(groups, state.read_only)
}

/// The three quick settings rows: the snap rows checked while their
/// setting is on (both are, out of the box), *Read-only* while the view is.
fn quick_rows(state: State) -> Vec<Row> {
    vec![
        Row(
            Entry::check("snap-grid", "Snap to grid", state.snap_to_grid),
            false,
        ),
        Row(
            Entry::check("snap-objects", "Snap to objects", state.snap_to_objects),
            false,
        ),
        Row(
            Entry::check("read-only", "Read-only", state.read_only),
            false,
        ),
    ]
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

/// The *Align* rows Scoria carries out, in Obsidian's order and groups.
const ALIGN_ROWS: [(&str, &str, Align); 12] = [
    ("align-left", "Align left", Align::Left),
    ("align-center", "Align center", Align::Center),
    ("align-right", "Align right", Align::Right),
    ("align-top", "Align top", Align::Top),
    ("align-middle", "Align middle", Align::Middle),
    ("align-bottom", "Align bottom", Align::Bottom),
    ("arrange-row", "Arrange in a row", Align::Row),
    ("arrange-column", "Arrange in a column", Align::Column),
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

/// *Align*'s submenu: Obsidian's thirteen rows in their groups, without
/// *Arrange in a grid*, whose rule for more than three cards is not known.
pub fn align_list() -> Vec<Entry> {
    let row = |i: usize| view(ALIGN_ROWS[i].0, ALIGN_ROWS[i].1);
    join(
        vec![
            (0..3).map(row).collect(),
            (3..6).map(row).collect(),
            (6..8).map(row).collect(),
            (8..10).map(row).collect(),
            (10..12).map(row).collect(),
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

/// The groups joined by one separator each, the empty ones (and, read-only,
/// the rows that edit) dropped first.
fn join(groups: Vec<Vec<Row>>, read_only: bool) -> Vec<Entry> {
    let mut out = Vec::new();
    for group in groups {
        let rows: Vec<Entry> = group
            .into_iter()
            .filter(|Row(_, edits)| !(read_only && *edits))
            .map(|Row(entry, _)| entry)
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

    fn labels(list: &[Entry]) -> Vec<&str> {
        list.iter().map(|e| e.label).collect()
    }

    fn row_labels(row: &[RowItem]) -> Vec<&str> {
        row.iter().map(|e| e.label).collect()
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
        c.nodes = vec![
            Node::new("g", NodeType::Group, -50.0, -50.0, 500.0, 300.0),
            t,
            f,
        ];
        let mut labelled = Edge::new("e1", "t", "f");
        labelled.label = Some("x".into());
        c.edges = vec![labelled, Edge::new("e2", "f", "t")];
        Scene::new(c)
    }

    fn row_for(nodes: &[&str], edges: &[&str], read_only: bool) -> Vec<&'static str> {
        let mut s = scene();
        s.selection = Selection {
            nodes: nodes.iter().map(|s| s.to_string()).collect(),
            edges: edges.iter().map(|s| s.to_string()).collect(),
        };
        floating_row(&s, read_only)
            .iter()
            .map(|r| r.label)
            .collect()
    }

    #[test]
    fn the_floating_row_follows_the_observed_table() {
        let common = ["Remove", "Set color", "Zoom to selection\n(Shift + 2)"];
        let with = |extra: &[&'static str]| {
            let mut v = common.to_vec();
            v.extend_from_slice(extra);
            v
        };
        assert_eq!(row_for(&["t"], &[], false), with(&["Edit"]));
        assert_eq!(row_for(&["f"], &[], false), with(&[]));
        assert_eq!(row_for(&["g"], &[], false), with(&["Edit label"]));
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
        assert_eq!(row_for(&["t"], &["e1"], false), with(&[]));
        assert!(row_for(&[], &[], false).is_empty());
        // Read-only: Zoom to selection alone, whatever is selected.
        for (n, e) in [(&["t"][..], &[][..]), (&[], &["e1"]), (&["t", "f"], &[])] {
            assert_eq!(row_for(n, e, true), vec!["Zoom to selection\n(Shift + 2)"]);
        }
        assert_eq!(row_labels(&[ZOOM]), vec![ZOOM.label]);
    }

    #[test]
    fn the_right_click_lists_are_obsidians_less_what_scoria_cannot_do() {
        let list = |t| labels(&context_list(t, STATE)).join(" | ");
        assert_eq!(
            list(Target::Text),
            "Zoom to selection | Edit | Convert to file... | --- | Remove"
        );
        assert_eq!(
            list(Target::Note),
            "Zoom to selection | --- | Open in new tab | Open in new window | --- | \
             Rename... | Move file to... | Bookmark... | --- | Open in default app | \
             Show in system explorer | Reveal file in navigation | --- | Remove"
        );
        assert_eq!(
            list(Target::File),
            "Zoom to selection | --- | Open in new window | --- | \
             Rename... | Move file to... | Bookmark... | --- | Open in default app | \
             Show in system explorer | Reveal file in navigation | --- | Remove"
        );
        assert_eq!(
            list(Target::Link),
            "Zoom to selection | Open external link | Copy URL | --- | Remove"
        );
        assert_eq!(
            list(Target::Group),
            "Zoom to selection | Edit label | --- | Remove"
        );
        assert_eq!(
            list(Target::Edge),
            "Edit label | Follow connection | --- | Remove"
        );
        assert_eq!(
            list(Target::Several),
            "Zoom to selection | Create group | --- | Cut | Copy | Paste | --- | Delete"
        );
        assert_eq!(
            list(Target::Background),
            "Add card | Add note from vault | Add media from vault | --- | Undo | --- | \
             Paste | --- | Snap to grid | Snap to objects | Read-only"
        );
        assert_eq!(list(Target::Connection), "Add card | Add note from vault");
    }

    #[test]
    fn undo_is_drawn_only_once_there_is_something_to_undo() {
        let fresh = State {
            can_undo: false,
            ..STATE
        };
        assert_eq!(
            labels(&context_list(Target::Background, fresh)).join(" | "),
            "Add card | Add note from vault | Add media from vault | --- | \
             Paste | --- | Snap to grid | Snap to objects | Read-only"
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
        let list = |t| labels(&context_list(t, ro)).join(" | ");
        // Observed: a text card's list is Zoom to selection alone.
        assert_eq!(list(Target::Text), "Zoom to selection");
        assert_eq!(list(Target::Edge), "Follow connection");
        assert_eq!(list(Target::Several), "Zoom to selection | --- | Copy");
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
    fn the_align_submenu_keeps_obsidians_order_and_groups() {
        assert_eq!(
            labels(&align_list()).join(" | "),
            "Align left | Align center | Align right | --- | Align top | Align middle | \
             Align bottom | --- | Arrange in a row | Arrange in a column | --- | \
             Distribute horizontal spacing | Distribute vertical spacing | --- | \
             Justify horizontally | Justify vertically"
        );
        for e in align_list().iter().filter(|e| !e.is_separator()) {
            assert!(align_of(e.id).is_some(), "{}", e.id);
        }
    }
}
