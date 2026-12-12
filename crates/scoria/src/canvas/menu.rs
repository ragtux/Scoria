//! The canvas's menus: a row of icon buttons that floats above the
//! selection, and the lists anchored at the pointer (the right-click lists)
//! or at a button (the floating row's submenus, the quick settings).
//!
//! This is the mechanism only. What each menu holds is
//! `scoria_canvas::menus`: Obsidian 1.14.5's lists as observed on
//! 2026-10-25, row for row (`docs/scoria/Specification.md`, "Observed canvas
//! menu behavior"). Every button names an item id that
//! [`CanvasView::menu_pick`] dispatches on, so a menu's contents are a
//! `Vec` of items and nothing else. A row Scoria does not carry out yet —
//! most were never observed doing anything — is drawn greyed, with
//! [`NOT_YET`] in its tooltip, and a click on it does nothing; a row that
//! opens a submenu carries a chevron.

use crate::assets::icon;
use crate::canvas::view::CanvasView;
use crate::theme::Theme;
use gpui::{
    anchored, deferred, div, prelude::*, px, Anchor, AnyElement, AnyView, App, Context, Div,
    Pixels, Point, Render, SharedString, Window,
};

/// A button in an icon row: the id the pick reports, its Lucide icon, and
/// the tooltip.
pub type IconItem = scoria_canvas::menus::RowItem;

/// An entry of a list: the id the pick reports, its text, and its check.
pub type ListItem = scoria_canvas::menus::Entry;

/// A button of an icon row, screen pixels.
pub const ICON_BUTTON: f32 = 32.0;
/// Gap between buttons and the row's padding.
pub const ICON_GAP: f32 = 0.0;
pub const ICON_PAD: f32 = 0.0;

/// What a row or button Scoria lists but does not carry out says, the tag
/// the Settings modal puts on a setting Scoria does not read.
pub const NOT_YET: &str = "not in Scoria yet";

/// The width an icon row of `n` buttons takes.
pub fn icon_row_width(n: usize) -> f32 {
    n as f32 * ICON_BUTTON + n.saturating_sub(1) as f32 * ICON_GAP + 2.0 * ICON_PAD
}

/// The height of an icon row.
pub fn icon_row_height() -> f32 {
    ICON_BUTTON + 2.0 * ICON_PAD
}

/// The small label a button shows on hover.
pub struct Tooltip {
    text: SharedString,
}

impl Render for Tooltip {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = cx.global::<Theme>().clone();
        // Obsidian's `.tooltip`: `--tooltip-color` on `--tooltip-background`
        // under `--tooltip-shadow`, no border (probe of 2026-11-04).
        div()
            .px_2()
            .py_1()
            .rounded_md()
            .bg(theme.tokens.tooltip_background)
            .shadow_md()
            .text_size(px(12.))
            .text_color(theme.tokens.tooltip_color)
            .child(self.text.clone())
    }
}

/// A tooltip builder for `.tooltip(..)`.
pub fn tooltip(text: impl Into<SharedString>) -> impl Fn(&mut Window, &mut App) -> AnyView {
    let text: SharedString = text.into();
    move |_, cx| cx.new(|_| Tooltip { text: text.clone() }).into()
}

/// A row of icon buttons; the caller positions it. `prefix` keys the
/// buttons' element ids, so two rows on screen do not share hover state.
pub fn icon_row(
    prefix: &'static str,
    items: &[IconItem],
    theme: &Theme,
    cx: &mut Context<CanvasView>,
) -> Div {
    let mut row = div()
        .flex()
        .flex_row()
        .items_center()
        .gap(px(ICON_GAP))
        .p(px(ICON_PAD))
        .rounded(px(4.))
        // `.canvas-menu`: the primary background in a border-coloured frame;
        // its buttons are `clickable-icon`s.
        .bg(theme.tokens.background_primary)
        .border_1()
        .border_color(theme.tokens.background_modifier_border)
        .shadow_md()
        .occlude();
    let t = &theme.tokens;
    for (ix, item) in items.iter().enumerate() {
        let id = item.id;
        let group: SharedString = format!("{prefix}-{ix}").into();
        let button = div()
            .id((prefix, ix))
            .group(group.clone())
            .w(px(ICON_BUTTON))
            .h(px(ICON_BUTTON))
            .flex()
            .items_center()
            .justify_center()
            .rounded_sm();
        // Not built: greyed, no hover, the tooltip says so, a click is lost.
        let button = if item.not_yet {
            button
                .tooltip(tooltip(format!("{}\n({NOT_YET})", item.label)))
                .child(icon(item.icon, crate::theme::ICON_SIZE, t.text_faint))
        } else {
            button
                .cursor_pointer()
                .hover(|s| s.bg(t.background_modifier_hover))
                .tooltip(tooltip(item.label))
                .on_click(cx.listener(move |this, _, window, cx| this.menu_pick(id, window, cx)))
                .child(
                    icon(item.icon, crate::theme::ICON_SIZE, t.icon_color)
                        .opacity(t.icon_opacity)
                        .group_hover(group, |s| {
                            s.opacity(t.icon_opacity_hover)
                                .text_color(t.icon_color_hover)
                        }),
                )
        };
        row = row.child(button);
    }
    row
}

/// A list with its corner at `position` (window pixels), drawn over
/// everything else in the style of the file explorer's menu: a checked
/// row carries a check at its right. A press outside it closes it.
pub fn context_menu(
    items: &[ListItem],
    position: Point<Pixels>,
    corner: Anchor,
    theme: &Theme,
    cx: &mut Context<CanvasView>,
) -> AnyElement {
    let mut list = div()
        .id("canvas-context-menu")
        .flex()
        .flex_col()
        .min_w(px(200.))
        .py_1()
        .bg(theme.tokens.menu_background)
        .border_1()
        .border_color(theme.tokens.menu_border_color)
        .rounded_md()
        .shadow_lg()
        .text_size(px(13.))
        .text_color(theme.tokens.text_normal)
        .occlude()
        .on_mouse_down_out(cx.listener(|this, _, _, cx| this.close_context_menu(cx)));
    for (ix, item) in items.iter().enumerate() {
        let id = item.id;
        if item.is_separator() {
            list = list.child(
                div()
                    .my_1()
                    .h(px(1.))
                    .bg(theme.tokens.background_modifier_border),
            );
            continue;
        }
        let row = div()
            .id(("canvas-context-item", ix))
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap_4()
            .px_3()
            .py_1()
            .child(item.label)
            // `mod-checked`: a `lucide-check` after the title.
            .children(
                item.checked
                    .then(|| icon("check", 14.0, theme.tokens.text_normal)),
            )
            .children(
                item.submenu
                    .then(|| icon("chevron-right", 14.0, theme.tokens.text_muted)),
            );
        // Not built: greyed like Obsidian's `is-disabled`, no hover, the
        // tooltip says why, and a click neither closes the list nor acts.
        let row = if item.not_yet {
            row.text_color(theme.tokens.text_faint)
                .tooltip(tooltip(NOT_YET))
        } else {
            row.cursor_pointer()
                .hover(|s| s.bg(theme.tokens.background_modifier_hover))
                .on_click(cx.listener(move |this, _, window, cx| {
                    this.close_context_menu(cx);
                    this.menu_pick(id, window, cx);
                }))
        };
        list = list.child(row);
    }
    deferred(
        anchored()
            .anchor(corner)
            .position(position)
            .snap_to_window_with_margin(px(8.))
            .child(list),
    )
    .with_priority(1)
    .into_any_element()
}
