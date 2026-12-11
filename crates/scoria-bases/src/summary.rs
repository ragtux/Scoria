//! Column summaries: the options Obsidian offers a column and what each one
//! computes over the column's values.
//!
//! **Observed** (`tools/obsidian-probe/results/2026-11-01-bases-ui.json`,
//! `s08` `submenus`/`summaryMenus`, `s18` `footer`/`footerMenu`, `s24`
//! `formulaHeaderSub`): the Summarize page lists, **alphabetically without
//! regard to case**, the built-in summaries that apply to the column's values
//! together with the base's own `summaries` formulas, each with its value
//! computed over the column. A number column (and a formula that yields
//! numbers) offers *Average*, *Max*, *Median*, *Min*, *Range*, *Stddev* and
//! *Sum* with *Empty*, *Filled* and *Unique*; a date column *Earliest*,
//! *Latest* and *Range* with the same three; a checkbox column *Checked* and
//! *Unchecked* with them; text, lists and files the three alone. A number
//! shows rounded to two decimals (`Average 3.71`, `Stddev 1.03`); a date
//! summary shows the date-time (`2026-02-28T00:00:00`); a date *Range* is
//! the humanized duration (`3 months`). The icons: `binary` for every
//! number-valued summary, `clock` for *Earliest* and *Latest*,
//! `calendar-range` for a date *Range*, `square-function` for a custom one.
//!
//! The view writes `summaries: {<id>: <Name>}` under the column's id as
//! `order` spells it (`rating: Average`, `formula.score: Max`), and *Hide
//! summary* removes the key. A custom summary's statement runs with
//! `values` bound to the column's values, the way the base's own
//! `customMean: values.mean().round(2)` reads.
//!
//! **Observed** on 1.15.1 (`tools/obsidian-probe/results/2026-12-10-gate-day6.json`,
//! `s40`, `s41`), over eleven rows whose `score` is 11, 8, 5, 14, 8, 5, 2 and
//! four times nothing, and whose `big` is 1234567.891, 1000, 0.5 and eight
//! times nothing:
//!
//! | Name | `score` | `big` |
//! | --- | --- | --- |
//! | Sum | 53 | 1235568.39 |
//! | Average | 4.82 | 112324.4 |
//! | Min | 2 | 0.5 |
//! | Max | 14 | 1234567.891 |
//! | Median | 8 | 1000 |
//! | Range | 12 | 1234567.391 |
//! | Stddev | 3.74 | 581745.21 |
//! | Empty | 4 | 8 |
//! | Filled | 7 | 3 |
//! | Unique | 6 | 4 |
//!
//! So: *Average* divides the sum by **every row**, the empty ones included
//! (53 / 11, where the seven notes alone answered 7.57); *Stddev* is the
//! **population** deviation of the numbers alone (3.74 with or without the
//! empty rows); *Min*, *Max*, *Median* and *Range* read the numbers alone
//! and show the full value, while *Sum*, *Average* and *Stddev* round to at
//! most two decimals with trailing zeros dropped; nothing takes a thousands
//! separator. *Unique* counts **empty as a value** (five scores and the
//! empty one). An empty list is *Filled*, not *Empty*: a `tags` column with
//! one `tags: []` and five notes without the key read `Empty 5`,
//! `Filled 6`, `Unique 6`.
//!
//! A summary with nothing to work on shows [`NO_VALUE`] where its value
//! would be — `Sum Empty` for a group with no numbers, `Range Empty` for one
//! with no dates — and so does a name that is no summary at all, the wrong
//! case included (`sum Empty`, `Nonsense Empty`).
//!
//! **Unprobed**: whether an empty *string* counts as *Empty* (it does here),
//! and what a custom summary that answers null draws.

use crate::context::SimpleContext;
use crate::eval::eval_str;
use crate::funcs::time::{between, humanize};
use crate::value::{FileData, Value};
use indexmap::IndexMap;
use std::sync::Arc;

/// What a column's values are, which decides its built-in options.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ValueClass {
    Number,
    Date,
    Checkbox,
    Other,
}

/// The class of a column from its values: the first non-null value decides,
/// the way a property's kind is inferred from its first value.
pub fn class_of<'a>(values: impl IntoIterator<Item = &'a Value>) -> ValueClass {
    for value in values {
        match value {
            Value::Null => continue,
            Value::Number(_) => return ValueClass::Number,
            Value::Date(_) => return ValueClass::Date,
            Value::Bool(_) => return ValueClass::Checkbox,
            _ => return ValueClass::Other,
        }
    }
    ValueClass::Other
}

/// The built-in summaries, each with the classes it applies to.
const BUILTIN: [(&str, &[ValueClass]); 14] = [
    ("Average", &[ValueClass::Number]),
    ("Checked", &[ValueClass::Checkbox]),
    ("Earliest", &[ValueClass::Date]),
    (
        "Empty",
        &[
            ValueClass::Number,
            ValueClass::Date,
            ValueClass::Checkbox,
            ValueClass::Other,
        ],
    ),
    (
        "Filled",
        &[
            ValueClass::Number,
            ValueClass::Date,
            ValueClass::Checkbox,
            ValueClass::Other,
        ],
    ),
    ("Latest", &[ValueClass::Date]),
    ("Max", &[ValueClass::Number]),
    ("Median", &[ValueClass::Number]),
    ("Min", &[ValueClass::Number]),
    ("Range", &[ValueClass::Number, ValueClass::Date]),
    ("Stddev", &[ValueClass::Number]),
    ("Sum", &[ValueClass::Number]),
    ("Unchecked", &[ValueClass::Checkbox]),
    (
        "Unique",
        &[
            ValueClass::Number,
            ValueClass::Date,
            ValueClass::Checkbox,
            ValueClass::Other,
        ],
    ),
];

/// One row of the Summarize page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SummaryOption {
    /// The name the view writes.
    pub name: String,
    /// A `summaries` formula of the base rather than a built-in.
    pub custom: bool,
}

/// The options a column of `class` offers, with the base's `custom`
/// summaries among them, in Obsidian's case-insensitive alphabetical order.
pub fn options(class: ValueClass, custom: &[String]) -> Vec<SummaryOption> {
    let mut out: Vec<SummaryOption> = BUILTIN
        .iter()
        .filter(|(_, classes)| classes.contains(&class))
        .map(|(name, _)| SummaryOption {
            name: name.to_string(),
            custom: false,
        })
        .collect();
    out.extend(custom.iter().map(|name| SummaryOption {
        name: name.clone(),
        custom: true,
    }));
    out.sort_by_key(|o| o.name.to_lowercase());
    out
}

/// The icon a summary row wears.
pub fn icon_of(name: &str, class: ValueClass, custom: bool) -> &'static str {
    if custom {
        return "square-function";
    }
    match (name, class) {
        ("Earliest", _) | ("Latest", _) => "clock",
        ("Range", ValueClass::Date) => "calendar-range",
        _ => "binary",
    }
}

/// What a built-in summary shows when it has nothing to work on, and what
/// a name that is no summary shows: observed, `Sum Empty`, `sum Empty`.
pub const NO_VALUE: &str = "Empty";

/// Whether a value counts as empty for *Empty* and *Filled*. An empty list
/// does not (observed: `tags: []` is *Filled*); an empty string does, which
/// is unprobed.
fn is_empty(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::Str(s) => s.is_empty(),
        _ => false,
    }
}

/// A number as *Sum*, *Average* and *Stddev* show it: rounded to two
/// decimals, printed the way a cell prints one, so trailing zeros drop
/// (`112324.4`, `12.5`) and there is no separator.
fn number_text(n: f64) -> String {
    let rounded = (n * 100.).round() / 100.;
    Value::Number(rounded).to_string()
}

/// A number as *Min*, *Max*, *Median* and *Range* show it: in full
/// (`1234567.891`, `1234567.391`).
fn full_text(n: f64) -> String {
    Value::Number(n).to_string()
}

/// What `name` computes over `values` — the text the summary cell draws.
/// `custom` is the statement of a `summaries` formula when `name` is one.
/// A built-in with nothing to work on (a *Max* over no numbers) and a name
/// that is neither a built-in nor a custom summary answer [`NO_VALUE`].
pub fn compute(name: &str, custom: Option<&str>, values: &[Value]) -> String {
    if let Some(statement) = custom {
        return evaluate_custom(statement, values);
    }
    let filled: Vec<&Value> = values.iter().filter(|v| !is_empty(v)).collect();
    let numbers: Vec<f64> = values
        .iter()
        .filter_map(|v| match v {
            Value::Number(n) => Some(*n),
            _ => None,
        })
        .collect();
    let dates: Vec<&crate::value::DateValue> = values
        .iter()
        .filter_map(|v| match v {
            Value::Date(d) => Some(d),
            _ => None,
        })
        .collect();
    match name {
        "Empty" => (values.len() - filled.len()).to_string(),
        "Filled" => filled.len().to_string(),
        // Empty is a value like any other, and a list is told from a
        // string of the same text: five scores and the empty one are 6.
        "Unique" => {
            let mut seen: Vec<(u8, String)> = Vec::new();
            for v in values {
                let class = match v {
                    Value::Null => 0,
                    Value::List(_) | Value::Tags(_) => 1,
                    _ => 2,
                };
                let entry = (class, v.to_string());
                if !seen.contains(&entry) {
                    seen.push(entry);
                }
            }
            seen.len().to_string()
        }
        "Checked" => values
            .iter()
            .filter(|v| matches!(v, Value::Bool(true)))
            .count()
            .to_string(),
        "Unchecked" => values
            .iter()
            .filter(|v| matches!(v, Value::Bool(false)))
            .count()
            .to_string(),
        "Earliest" => dates
            .iter()
            .min_by_key(|d| d.at)
            .map(|d| d.at.format("%Y-%m-%dT%H:%M:%S").to_string())
            .unwrap_or_else(|| NO_VALUE.to_string()),
        "Latest" => dates
            .iter()
            .max_by_key(|d| d.at)
            .map(|d| d.at.format("%Y-%m-%dT%H:%M:%S").to_string())
            .unwrap_or_else(|| NO_VALUE.to_string()),
        "Range" if !dates.is_empty() && numbers.is_empty() => {
            let earliest = dates.iter().min_by_key(|d| d.at).unwrap();
            let latest = dates.iter().max_by_key(|d| d.at).unwrap();
            humanize(&between(earliest, latest))
        }
        "Average" | "Sum" | "Max" | "Min" | "Range" | "Median" | "Stddev" if numbers.is_empty() => {
            NO_VALUE.to_string()
        }
        // Over every row, the empty ones included: 53 / 11 is 4.82.
        "Average" => number_text(numbers.iter().sum::<f64>() / values.len() as f64),
        "Sum" => number_text(numbers.iter().sum()),
        "Max" => full_text(numbers.iter().cloned().fold(f64::MIN, f64::max)),
        "Min" => full_text(numbers.iter().cloned().fold(f64::MAX, f64::min)),
        "Range" => full_text(
            numbers.iter().cloned().fold(f64::MIN, f64::max)
                - numbers.iter().cloned().fold(f64::MAX, f64::min),
        ),
        "Median" => {
            let mut sorted = numbers.clone();
            sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let n = sorted.len();
            let median = if n % 2 == 1 {
                sorted[n / 2]
            } else {
                (sorted[n / 2 - 1] + sorted[n / 2]) / 2.
            };
            full_text(median)
        }
        // The population deviation of the numbers alone: 3.74 over the
        // seven scores, whether or not the four empty rows are there.
        "Stddev" => {
            let n = numbers.len() as f64;
            let mean = numbers.iter().sum::<f64>() / n;
            let variance = numbers.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / n;
            number_text(variance.sqrt())
        }
        _ => NO_VALUE.to_string(),
    }
}

/// Runs a summary statement with `values` bound to the column's values.
fn evaluate_custom(statement: &str, values: &[Value]) -> String {
    let mut properties = IndexMap::new();
    properties.insert("values".to_string(), Value::List(values.to_vec()));
    let ctx = SimpleContext {
        file: Some(Arc::new(FileData {
            properties,
            ..FileData::default()
        })),
        ..SimpleContext::default()
    };
    match eval_str(statement, &ctx) {
        Ok(Value::Number(n)) => number_text(n),
        Ok(Value::Null) => String::new(),
        Ok(v) => v.to_string(),
        Err(_) => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::value::DateValue;
    use chrono::NaiveDate;

    fn n(v: f64) -> Value {
        Value::Number(v)
    }

    fn date(y: i32, m: u32, d: u32) -> Value {
        Value::Date(DateValue {
            at: NaiveDate::from_ymd_opt(y, m, d)
                .unwrap()
                .and_hms_opt(0, 0, 0)
                .unwrap(),
            has_time: false,
        })
    }

    #[test]
    fn the_options_are_alphabetical_per_class_with_the_customs_among_them() {
        let custom = vec!["customMean".to_string()];
        let names = |class| -> Vec<String> {
            options(class, &custom)
                .into_iter()
                .map(|o| o.name)
                .collect()
        };
        // `s18` `footerMenu` on Rating.
        assert_eq!(
            names(ValueClass::Number),
            [
                "Average",
                "customMean",
                "Empty",
                "Filled",
                "Max",
                "Median",
                "Min",
                "Range",
                "Stddev",
                "Sum",
                "Unique"
            ]
        );
        // `s18` `summaryMenus` on `file name`, on `due` and on `done`.
        assert_eq!(
            names(ValueClass::Other),
            ["customMean", "Empty", "Filled", "Unique"]
        );
        assert_eq!(
            names(ValueClass::Date),
            [
                "customMean",
                "Earliest",
                "Empty",
                "Filled",
                "Latest",
                "Range",
                "Unique"
            ]
        );
        assert_eq!(
            names(ValueClass::Checkbox),
            [
                "Checked",
                "customMean",
                "Empty",
                "Filled",
                "Unchecked",
                "Unique"
            ]
        );
        assert!(options(ValueClass::Number, &custom)
            .iter()
            .any(|o| o.custom && o.name == "customMean"));
    }

    #[test]
    fn the_numbers_round_to_two_decimals_like_the_footer() {
        // `s18` `footer`: Average 3.71 over Sum 26, Filled 7, Max 5, Min 2,
        // Median 4, Range 3, Unique 4.
        let values = vec![n(2.), n(3.), n(4.), n(4.), n(4.), n(4.), n(5.)];
        assert_eq!(compute("Average", None, &values), "3.71");
        assert_eq!(compute("Sum", None, &values), "26");
        assert_eq!(compute("Max", None, &values), "5");
        assert_eq!(compute("Min", None, &values), "2");
        assert_eq!(compute("Median", None, &values), "4");
        assert_eq!(compute("Range", None, &values), "3");
        assert_eq!(compute("Unique", None, &values), "4");
        assert_eq!(compute("Filled", None, &values), "7");
        assert_eq!(compute("Empty", None, &values), "0");
        assert_eq!(compute("Average", None, &[n(3.), n(4.), n(7.)]), "4.67");
        assert_eq!(compute("Average", None, &[Value::Null]), "Empty");
        // A custom statement runs over `values`.
        assert_eq!(
            compute("customMean", Some("values.mean().round(2)"), &values),
            "3.71"
        );
    }

    #[test]
    fn dates_summarize_to_date_times_and_a_humanized_range() {
        // `s18` `summaryMenus` on `due`: Earliest 2026-02-28T00:00:00,
        // Latest 2026-05-20T00:00:00, Range "3 months".
        let values = vec![date(2026, 2, 28), Value::Null, date(2026, 5, 20)];
        assert_eq!(class_of(&values), ValueClass::Date);
        assert_eq!(compute("Earliest", None, &values), "2026-02-28T00:00:00");
        assert_eq!(compute("Latest", None, &values), "2026-05-20T00:00:00");
        assert_eq!(compute("Range", None, &values), "3 months");
        assert_eq!(compute("Empty", None, &values), "1");
        assert_eq!(compute("Filled", None, &values), "2");
        // Two dates and the empty one, which counts as a value.
        assert_eq!(compute("Unique", None, &values), "3");
    }

    #[test]
    fn checkboxes_count_and_the_class_follows_the_first_value() {
        let values = vec![Value::Bool(false), Value::Bool(false), Value::Null];
        assert_eq!(class_of(&values), ValueClass::Checkbox);
        assert_eq!(compute("Checked", None, &values), "0");
        assert_eq!(compute("Unchecked", None, &values), "2");
        assert_eq!(
            class_of(&[Value::Null, Value::Str("x".into())]),
            ValueClass::Other
        );
        assert_eq!(class_of(&[]), ValueClass::Other);
        assert_eq!(icon_of("Earliest", ValueClass::Date, false), "clock");
        assert_eq!(icon_of("Range", ValueClass::Date, false), "calendar-range");
        assert_eq!(icon_of("Range", ValueClass::Number, false), "binary");
        assert_eq!(
            icon_of("customMean", ValueClass::Number, true),
            "square-function"
        );
    }

    /// The eleven rows of the gate's vault, in the view's order, and the
    /// four groups `state` splits them into (`2026-12-10-gate-day6.json`,
    /// `s41` `byName`).
    fn scores() -> Vec<Value> {
        let e = Value::Null;
        vec![
            n(11.),
            n(8.),
            n(5.),
            n(14.),
            n(8.),
            n(5.),
            n(2.),
            e.clone(),
            e.clone(),
            e.clone(),
            e,
        ]
    }

    fn score_groups() -> [Vec<Value>; 4] {
        let e = Value::Null;
        [
            vec![n(5.), n(5.)],
            vec![n(8.), n(8.)],
            vec![n(14.), n(11.)],
            vec![n(2.), e.clone(), e.clone(), e.clone(), e],
        ]
    }

    fn big() -> Vec<Value> {
        let mut values = vec![n(1234567.891), n(1000.), n(0.5)];
        values.extend(std::iter::repeat_n(Value::Null, 8));
        values
    }

    #[test]
    fn the_foot_of_the_gates_table_reads_as_obsidians_does() {
        let foot = |name: &str| compute(name, None, &scores());
        assert_eq!(foot("Sum"), "53");
        // Over all eleven rows, not the seven with a score.
        assert_eq!(foot("Average"), "4.82");
        assert_eq!(foot("Min"), "2");
        assert_eq!(foot("Max"), "14");
        assert_eq!(foot("Median"), "8");
        assert_eq!(foot("Range"), "12");
        // The population deviation.
        assert_eq!(foot("Stddev"), "3.74");
        assert_eq!(foot("Empty"), "4");
        assert_eq!(foot("Filled"), "7");
        // Empty counts as a value.
        assert_eq!(foot("Unique"), "6");
        // `onlyNotesWithAScore`: the seven alone.
        let seven = &scores()[..7];
        assert_eq!(compute("Average", None, seven), "7.57");
        assert_eq!(compute("Stddev", None, seven), "3.74");
        assert_eq!(compute("Unique", None, seven), "5");
    }

    #[test]
    fn each_group_of_the_gates_table_reads_as_obsidians_does() {
        let per = |name: &str| -> Vec<String> {
            score_groups()
                .iter()
                .map(|values| compute(name, None, values))
                .collect()
        };
        assert_eq!(per("Sum"), ["10", "16", "25", "2"]);
        assert_eq!(per("Average"), ["5", "8", "12.5", "0.4"]);
        assert_eq!(per("Min"), ["5", "8", "11", "2"]);
        assert_eq!(per("Max"), ["5", "8", "14", "2"]);
        assert_eq!(per("Median"), ["5", "8", "12.5", "2"]);
        assert_eq!(per("Range"), ["0", "0", "3", "0"]);
        assert_eq!(per("Stddev"), ["0", "0", "1.5", "0"]);
        assert_eq!(per("Empty"), ["0", "0", "0", "4"]);
        assert_eq!(per("Filled"), ["2", "2", "2", "1"]);
        assert_eq!(per("Unique"), ["1", "1", "2", "2"]);
    }

    #[test]
    fn large_numbers_round_only_where_obsidian_rounds_them() {
        let of = |name: &str| compute(name, None, &big());
        assert_eq!(of("Sum"), "1235568.39");
        assert_eq!(of("Average"), "112324.4");
        assert_eq!(of("Min"), "0.5");
        assert_eq!(of("Max"), "1234567.891");
        assert_eq!(of("Median"), "1000");
        assert_eq!(of("Range"), "1234567.391");
        assert_eq!(of("Stddev"), "581745.21");
        assert_eq!(of("Empty"), "8");
        assert_eq!(of("Filled"), "3");
        assert_eq!(of("Unique"), "4");
    }

    #[test]
    fn a_summary_with_nothing_to_work_on_reads_empty() {
        // `s40`: the None group once Item 7's score is gone, `Sum Empty`.
        let none = vec![Value::Null; 4];
        for name in [
            "Sum", "Average", "Min", "Max", "Median", "Range", "Stddev", "Earliest", "Latest",
        ] {
            assert_eq!(compute(name, None, &none), "Empty", "{name}");
        }
        // A text column has no numbers either (`s41` `footCells`).
        let text = vec![Value::Str("open".into()), Value::Str("done".into())];
        assert_eq!(compute("Sum", None, &text), "Empty");
        // A name that is no summary, the wrong case included.
        assert_eq!(compute("sum", None, &scores()), "Empty");
        assert_eq!(compute("Nonsense", None, &scores()), "Empty");
        // The counts are counts, never `Empty`.
        assert_eq!(compute("Empty", None, &none), "4");
        assert_eq!(compute("Filled", None, &none), "0");
        assert_eq!(compute("Unique", None, &none), "1");
        assert_eq!(compute("Checked", None, &none), "0");
    }

    #[test]
    fn an_empty_list_is_filled_and_its_own_value() {
        // `s41` `summaries on other types`, the `tags` column: four distinct
        // lists over five notes, one `tags: []`, five notes without the key
        // read Empty 5, Filled 6, Unique 6.
        let list =
            |items: &[&str]| Value::List(items.iter().map(|s| Value::Str((*s).into())).collect());
        let mut values = vec![
            list(&["red", "blue"]),
            list(&["red"]),
            list(&["blue"]),
            list(&["blue", "red"]),
            list(&["red"]),
            list(&[]),
        ];
        values.extend(std::iter::repeat_n(Value::Null, 5));
        assert_eq!(compute("Empty", None, &values), "5");
        assert_eq!(compute("Filled", None, &values), "6");
        assert_eq!(compute("Unique", None, &values), "6");
    }

    #[test]
    fn the_gates_dates_and_checkboxes() {
        // `s41`: Earliest 2026-12-11T00:00:00, Latest 2026-12-16T00:00:00,
        // Range `5 days`; six unchecked boxes read Checked 0, Unchecked 6.
        let mut dates: Vec<Value> = (11..=16).map(|d| date(2026, 12, d)).collect();
        dates.extend(std::iter::repeat_n(Value::Null, 5));
        assert_eq!(compute("Earliest", None, &dates), "2026-12-11T00:00:00");
        assert_eq!(compute("Latest", None, &dates), "2026-12-16T00:00:00");
        assert_eq!(compute("Range", None, &dates), "5 days");
        assert_eq!(compute("Unique", None, &dates), "7");
        assert_eq!(compute("Range", None, &[Value::Null]), "Empty");
        let mut boxes = vec![Value::Bool(false); 6];
        boxes.extend(std::iter::repeat_n(Value::Null, 5));
        assert_eq!(compute("Checked", None, &boxes), "0");
        assert_eq!(compute("Unchecked", None, &boxes), "6");
        assert_eq!(compute("Unique", None, &boxes), "2");
    }
}
