//! What a canvas links to. Obsidian keeps a record for a `.canvas` beside
//! the notes' own: a file card is a link to its file, and a text card's
//! links and embeds are links from the canvas. They are in `resolvedLinks`
//! and `unresolvedLinks` under the canvas's path, so a canvas is counted
//! among a note's backlinks, listed in its Backlinks pane and joined to it
//! in the graph (observed on Obsidian 1.15.1, Parity gate day 7, D58:
//! `tools/obsidian-probe/gate-day7.mjs`, steps s41 and s42).
//!
//! A group's label, an edge's label and a link card's address are not
//! links, and a tag in a card is not in the tag index.

use crate::{index_markdown, LinkCache};
use scoria_formats::canvas::{Canvas, NodeType};

/// One card of a canvas that can hold links.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CanvasCard {
    /// A file card: the file's vault path with the card's subpath, which is
    /// the link Obsidian records for it (`Tech Stack.md#Databases`).
    File { link: String },
    /// A text card: its text, and the links and embeds in it in the order
    /// they are written, with positions inside that text.
    Text { text: String, links: Vec<LinkCache> },
}

/// The cards of one canvas that link somewhere, in the file's order.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CanvasLinks {
    pub cards: Vec<CanvasCard>,
}

impl CanvasLinks {
    /// Every link text, a file card's and each text card's, in order.
    pub fn links(&self) -> impl Iterator<Item = (&str, bool)> {
        self.cards.iter().flat_map(|card| {
            let (file, text): (Option<&str>, &[LinkCache]) = match card {
                CanvasCard::File { link } => (Some(link.as_str()), &[]),
                CanvasCard::Text { links, .. } => (None, links.as_slice()),
            };
            file.into_iter()
                .map(|l| (l, true))
                .chain(text.iter().map(|l| (l.link.as_str(), false)))
        })
    }
}

/// Reads a canvas's links. A file that is not a canvas Obsidian can read
/// (empty, or not JSON) links to nothing.
pub fn index_canvas(json: &str) -> CanvasLinks {
    let Ok(canvas) = Canvas::from_json(json) else {
        return CanvasLinks::default();
    };
    let mut cards = Vec::new();
    for node in &canvas.nodes {
        match node.kind {
            NodeType::File => {
                if let Some(file) = node.file.as_deref().filter(|f| !f.is_empty()) {
                    let link = format!("{file}{}", node.subpath.as_deref().unwrap_or(""));
                    cards.push(CanvasCard::File { link });
                }
            }
            NodeType::Text => {
                let Some(text) = node.text.as_deref() else {
                    continue;
                };
                let meta = index_markdown(text);
                let mut links: Vec<LinkCache> = meta.links.into_iter().chain(meta.embeds).collect();
                if links.is_empty() {
                    continue;
                }
                links.sort_by_key(|l| l.position.start.offset);
                cards.push(CanvasCard::Text {
                    text: text.to_string(),
                    links,
                });
            }
            _ => {}
        }
    }
    CanvasLinks { cards }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The probe's canvas: a text card with a link nothing stands behind, an
    /// embed, a Markdown link and a tag; a file card with a subpath; a group
    /// and an edge whose labels look like links; a link card.
    const PROBE: &str = r##"{"nodes":[
        {"id":"a1","type":"text","text":"[[No Such Note D7]] and ![[Tech Stack]] and [md](Infrastructure.md) and #d7tag","x":0,"y":0,"width":250,"height":60},
        {"id":"a2","type":"file","file":"Tech Stack.md","subpath":"#Databases","x":0,"y":100,"width":400,"height":400},
        {"id":"a3","type":"file","file":"Gone D7.md","x":0,"y":600,"width":400,"height":400},
        {"id":"a4","type":"group","label":"[[Infrastructure]]","x":-20,"y":-20,"width":500,"height":100},
        {"id":"a5","type":"link","url":"https://example.com","x":500,"y":0,"width":400,"height":400},
        {"id":"a6","type":"text","text":"No links here.","x":0,"y":0,"width":250,"height":60}],
        "edges":[{"id":"e1","fromNode":"a1","fromSide":"bottom","toNode":"a2","toSide":"top","label":"[[Infrastructure]]"}]}"##;

    #[test]
    fn a_canvas_links_through_its_file_cards_and_its_text_cards() {
        let links = index_canvas(PROBE);
        let all: Vec<(&str, bool)> = links.links().collect();
        assert_eq!(
            all,
            [
                ("No Such Note D7", false),
                ("Tech Stack", false),
                ("Infrastructure.md", false),
                ("Tech Stack.md#Databases", true),
                ("Gone D7.md", true),
            ]
        );
        let CanvasCard::Text { text, links } = &links.cards[0] else {
            panic!("the first card is the text card");
        };
        let embed = &links[1];
        assert_eq!(
            &text[embed.position.start.offset..embed.position.end.offset],
            "![[Tech Stack]]"
        );
    }

    #[test]
    fn what_is_not_a_canvas_links_to_nothing() {
        assert_eq!(index_canvas(""), CanvasLinks::default());
        assert_eq!(index_canvas("not json"), CanvasLinks::default());
        assert_eq!(index_canvas("{}"), CanvasLinks::default());
    }
}
