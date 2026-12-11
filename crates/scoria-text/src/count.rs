//! The status bar's word and character counts, as Obsidian's Word count
//! plugin makes them ([[Specification#The status bar's counts]], read by
//! `tools/obsidian-probe/word-count.mjs`).
//!
//! Nothing here knows Markdown: a link's target, a code block and a comment
//! are counted as the text they are written as. The one thing a note leaves
//! out is its properties block.

use std::sync::OnceLock;

use regex::Regex;

/// What the bar reads for a stretch of text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Counts {
    pub words: usize,
    /// UTF-16 code units, so a character outside the Basic Multilingual
    /// Plane is two and a decomposed accent is one more than a composed one.
    pub chars: usize,
}

/// The counts of `text` as it stands: a selection, or a note's body.
pub fn count(text: &str) -> Counts {
    Counts {
        words: words().find_iter(text).count(),
        chars: text.chars().map(char::len_utf16).sum(),
    }
}

/// The counts of a note: everything after its properties block. A block
/// that is never closed is not one, and is counted as text.
pub fn count_note(text: &str) -> Counts {
    let body = match scoria_markdown::extract_frontmatter(text) {
        Some(block) => &text[block.end..],
        None => text.strip_prefix('\u{feff}').unwrap_or(text),
    };
    count(body)
}

/// A count the way the bar writes it, grouped in threes: `3,241`.
pub fn grouped(n: usize) -> String {
    let digits = n.to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (i, d) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(d);
    }
    out
}

/// One word.
///
/// A word is a run of letters, ASCII digits, hyphen-minus and the two
/// apostrophes (`'`, `’`); a full stop or a comma between two ASCII digits
/// stays inside the run (`1,000.50`, `v1.2`) and nowhere else (`a.5` is
/// two). A kana letter, a unified ideograph or a Tibetan letter is a word by
/// itself and ends the run on either side of it. Only letters of the Basic
/// Multilingual Plane count, and no mark, so a decomposed accent splits a
/// word where the composed one does not; digits other than `0`-`9` are not
/// counted at all. The Tamil block is the exception the sweep found: every
/// code point of it, marks and digits included, runs into words.
///
/// Obsidian's letters are those of Unicode 8; `\p{L}` here is the current
/// table, so a letter added since counts here and not there.
fn words() -> &'static Regex {
    static WORDS: OnceLock<Regex> = OnceLock::new();
    WORDS.get_or_init(|| {
        // The blocks whose letters are words of their own.
        let blocks = r"\x{0F00}-\x{0FFF}\x{3040}-\x{30FF}\x{4E00}-\x{9FFF}";
        let own = format!(r"[\p{{L}}&&[{blocks}]]");
        // What runs into a word, the digits aside.
        let run = format!(
            r"[\-'\x{{2019}}\x{{0B80}}-\x{{0BFF}}[\p{{L}}&&[\x{{0}}-\x{{FFFF}}]--[{blocks}]]]"
        );
        Regex::new(&format!(r"(?:[0-9]+(?:[,.][0-9]+)*|{run})+|{own}")).expect("the word pattern")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words_of(text: &str) -> usize {
        count(text).words
    }

    /// Every row is a reading of Obsidian 1.15.1's bar
    /// (`2026-12-07-word-count.json`, `s01`).
    #[test]
    fn words_are_counted_as_obsidian_counts_them() {
        for (text, words) in [
            ("one two three", 3),
            ("one, two. three! (four) \"five\" [six]", 6),
            ("well-known up-to-date - -- --- -a a-", 7),
            ("don't it's 'quoted' rock 'n' roll", 6),
            ("don\u{2019}t it\u{2019}s \u{2018}quoted\u{2019}", 3),
            ("snake_case _lead trail_ a_b_c __", 7),
            ("1 22 333 007", 4),
            ("3.5 1,000 1.000,5 1,2,3 1. .5 5. 1..2 1,,2", 11),
            ("3rd v2 foo123bar 12abc a1b2 1a 2026-12-07 15:30", 9),
            ("-5 +5 $5.00 50% 5kg 5km/h #5 5x5 1e10 0x1F", 11),
            ("| = ~ * # $ % & + / \\ < > ^ @ ! ?", 0),
            ("/home/user/big_data/file.txt", 6),
            ("https://example.com/a-b?x=1&y=two#frag", 9),
            ("someone@example.com", 3),
            ("e.g. i.e. a.b a/b and/or C++ C# .NET node.js", 15),
            ("a\u{2014}b a\u{2013}b a \u{2014} b wait\u{2026} what", 8),
            ("caf\u{e9} na\u{ef}ve \u{dc}n\u{ef}c\u{f6}d\u{e9} \u{e5} \u{f1} \u{df} \u{e6} \u{153} \u{f8}", 9),
            ("a\u{a0}b", 2),
            ("", 0),
            ("\n", 0),
        ] {
            assert_eq!(words_of(text), words, "{text:?}");
        }
    }

    /// A full stop or a comma joins two ASCII digits and nothing else
    /// (`s05`'s joiners).
    #[test]
    fn a_separator_joins_digits_only() {
        for (text, words) in [
            ("v1.2", 1),
            ("a.5", 2),
            ("a,5", 2),
            ("1.a", 2),
            ("1.2.3", 1),
            ("1.2,3", 1),
            ("-.5", 2),
            ("a-.5", 2),
            ("1.5-2.5", 1),
            ("a.b.5", 3),
            ("1.5a", 1),
            ("1.5.a", 2),
            ("1,000,000.50", 1),
            ("1.2.", 1),
            ("1,", 1),
            (",1", 1),
            ("'", 1),
            ("\u{2019}", 1),
            ("''", 1),
            ("a''b", 1),
            ("5'a", 1),
            ("-", 1),
            ("--a--", 1),
        ] {
            assert_eq!(words_of(text), words, "{text:?}");
        }
    }

    /// Kana and ideographs are a word a character; Hangul, and every other
    /// script, runs into words, and a mark is in neither.
    #[test]
    fn scripts_count_as_obsidian_counts_them() {
        for (text, words) in [
            ("\u{65e5}\u{672c}\u{8a9e}\u{306e}\u{30c6}\u{30ad}\u{30b9}\u{30c8}", 8),
            ("\u{65e5}\u{672c}\u{8a9e}\u{306e}\u{30c6}\u{30ad}\u{30b9}\u{30c8} \u{4e2d}\u{6587}\u{5b57}\u{7b26}", 12),
            ("\u{d55c}\u{ad6d}\u{c5b4} \u{d14d}\u{c2a4}\u{d2b8}", 2),
            ("abc\u{65e5}\u{672c}def \u{65e5}\u{672c}abc", 7),
            ("\u{43f}\u{440}\u{438}\u{432}\u{435}\u{442} \u{43c}\u{438}\u{440}", 2),
            ("\u{645}\u{631}\u{62d}\u{628}\u{627} \u{628}\u{643}", 2),
            // Thai and Devanagari break at their vowel signs.
            ("\u{e2a}\u{e27}\u{e31}\u{e2a}\u{e14}\u{e35} \u{e04}\u{e23}\u{e31}\u{e1a}", 4),
            ("\u{928}\u{92e}\u{938}\u{94d}\u{924}\u{947} \u{926}\u{941}\u{928}\u{93f}\u{92f}\u{93e}", 5),
            // A decomposed accent splits; the composed letter does not.
            ("cafe\u{301} nai\u{308}ve", 3),
            ("\u{1f600} hello \u{1f44d} world\u{1f600}", 2),
            ("\u{65e5}\u{672c}\u{3001}\u{8a9e}\u{3002}\u{300c}\u{5f15}\u{7528}\u{300d}", 5),
            // Fullwidth letters are letters, fullwidth digits are not digits.
            ("\u{ff21}\u{ff22}\u{ff23} \u{ff11}\u{ff12}\u{ff13}", 1),
            // Halfwidth katakana runs; the prolonged sound mark is kana.
            ("\u{ff83}\u{ff77}\u{ff7d}\u{ff84} \u{30c6}\u{30ad}\u{30b9}\u{30c8} \u{30fc}", 6),
            ("\u{663}.\u{663}", 0),
            ("\u{65e5}'\u{672c}", 3),
            ("\u{65e5}-\u{672c}", 3),
            // Extension A and the compatibility ideographs run like letters;
            // a letter outside the BMP is no word at all.
            ("a\u{3400}b", 1),
            ("a\u{f900}b", 1),
            ("a\u{20000}b", 2),
            ("a\u{1d400}b", 2),
            // Tibetan letters stand alone like kana (the sweep, `s06`), and
            // the whole Tamil block runs, its marks and digits too.
            ("a\u{f40}b", 3),
            ("\u{f40}\u{f41}", 2),
            ("a\u{f0b}b", 2),
            ("\u{b95}\u{bbe}\u{be7}", 1),
            ("a\u{9fa7}b", 3),
            // The kana blocks' punctuation is not kana.
            ("a\u{30fb}b", 2),
            ("a\u{309b}b", 2),
        ] {
            assert_eq!(words_of(text), words, "{text:?}");
        }
    }

    /// Markdown is counted as it is written.
    #[test]
    fn markup_is_counted_as_text() {
        for (text, words) in [
            ("# Heading one\n\n## Second heading\n", 4),
            ("A [[Target Note|shown text]] here", 6),
            ("a [web link](https://example.com/a-b) here", 8),
            ("```rust\nfn main() { println!(\"hi\"); }\n```\n", 5),
            ("| Col A | Col B |\n| --- | --- |\n| one two | three |\n", 9),
            ("- one\n- [ ] two\n- [x] three\n1. four\n", 9),
            ("seen %%hidden words%% seen\n\n%%\nblock hidden\n%%\n", 6),
            (
                "<b>bold</b> <!-- gone away --> <span class=\"x\">in span</span>",
                13,
            ),
            ("above\n\n---\n\nbelow\n", 3),
            ("a paragraph ^block-id\n", 3),
        ] {
            assert_eq!(words_of(text), words, "{text:?}");
        }
    }

    #[test]
    fn characters_are_utf16_units_with_every_space_and_newline() {
        for (text, chars) in [
            ("ab", 2),
            ("a  b", 4),
            ("a\tb", 3),
            ("a\n\nb", 4),
            ("ab\n\n", 4),
            (" ab ", 4),
            ("a\r\nb\r\n", 6),
            ("\u{1f600}", 2),
            ("\u{1f44d}\u{1f3fd}", 4),
            ("\u{e9}", 1),
            ("e\u{301}", 2),
            ("", 0),
            ("\n", 1),
        ] {
            assert_eq!(count(text).chars, chars, "{text:?}");
        }
    }

    /// The properties block is left out, fences and all; a block that is
    /// not one is text.
    #[test]
    fn a_note_is_counted_without_its_properties() {
        let c = |text: &str| {
            let c = count_note(text);
            (c.words, c.chars)
        };
        assert_eq!(
            c("---\ntitle: Some title here\ntags:\n  - one\n  - two\n---\nbody words here\n"),
            (3, 16)
        );
        assert_eq!(c("---\ntitle: Some title here\n---\n"), (0, 0));
        assert_eq!(c("---\ntitle: Some title here\n---"), (0, 0));
        assert_eq!(c("---\n---\nbody\n"), (1, 5));
        assert_eq!(c("---\na: 1\nb: 2\nc: 3\n---\n\nbody\n"), (1, 6));
        assert_eq!(c("text\n---\ntitle: x\n---\n"), (5, 22));
        assert_eq!(c("---\ntitle: x\nbody words\n"), (5, 24));
    }

    #[test]
    fn a_count_is_grouped_in_threes() {
        assert_eq!(grouped(0), "0");
        assert_eq!(grouped(999), "999");
        assert_eq!(grouped(3241), "3,241");
        assert_eq!(grouped(1234567), "1,234,567");
    }
}
