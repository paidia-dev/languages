//! Places: egglog counts bytes, and in its messages lines and characters from 1; LSP counts lines
//! from 0 and UTF-16 units.

use serde_json::{Value as Json, json};

use crate::FILE;
use crate::syntax::Node;

fn position(text: &str, byte: usize) -> Json {
    let before = text.get(..byte).unwrap_or(text);
    let start = before.rfind('\n').map_or(0, |i| i + 1);
    json!({
        "line": before.matches('\n').count(),
        "character": before[start..].encode_utf16().count(),
    })
}

/// The LSP range of bytes `start..end` of `text`.
pub fn range(text: &str, start: usize, end: usize) -> Json {
    json!({ "start": position(text, start), "end": position(text, end) })
}

/// An LSP diagnostic; one without a place is at the document's start.
pub fn diagnostic(text: &str, at: Option<(usize, usize)>, severity: u32, message: &str) -> Json {
    let (start, end) = at.unwrap_or_default();
    json!({
        "range": range(text, start, end),
        "severity": severity,
        "source": "egglog",
        "message": message,
    })
}

/// A place in the document, as egglog's messages write one: the text before it, its lines and
/// characters ("3:1-9", "3:1-4:2"), and the text after, which starts with what stands there.
fn find(message: &str) -> Option<(&str, &str, &str)> {
    let end = format!(" of {FILE}: ");
    message.match_indices("In ").find_map(|(i, word)| {
        let (place, rest) = message[i + word.len()..].split_once(&end)?;
        let digits = place.bytes().all(|b| b.is_ascii_digit() || b":-".contains(&b));
        digits.then_some((&message[..i], place, rest))
    })
}

/// Whether a message says where.
pub fn has(message: &str) -> bool {
    find(message).is_some()
}

/// A message for the reader: its lines count from the reader's first, `first_line`, and the page's
/// before that are in a file of their own.
pub fn shown(message: &str, first_line: usize) -> String {
    let Some((before, place, rest)) = find(message).filter(|_| first_line > 0) else {
        return message.to_string();
    };
    let line = |place: &str| -> usize {
        place.split_once(':').and_then(|(line, _)| line.parse().ok()).unwrap_or(0)
    };
    let hidden = line(place) <= first_line;
    let ends = place.split('-').map(|end| match end.split_once(':') {
        Some((_, column)) if !hidden => format!("{}:{column}", line(end) - first_line),
        _ => end.to_string(),
    });
    let ends = ends.collect::<Vec<_>>().join("-");
    let file = if hidden { "setup.egg" } else { FILE };
    format!("{before}In {ends} of {file}: {}", shown(rest, first_line))
}

/// An error's place in the document and its own words. egglog starts the text of an error or a
/// warning with its place and what stands there, "In 3:1-9 of main.egg: (check …)", then a new
/// line; an error of running code has them in its middle, "Panic: In 3:1-9 of main.egg: (+ x 1)
/// failed", and keeps there what stands at the place. `forms` are the document's (`syntax::read`).
pub fn of_message(
    message: &str,
    text: &str,
    forms: &[Node],
) -> (Option<(usize, usize)>, String) {
    let place = find(message).and_then(|(before, place, rest)| {
        let (line, column) = place.split_once('-')?.0.split_once(':')?;
        Some((before, byte(text, line.parse().ok()?, column.parse().ok()?)?, rest))
    });
    let Some((before, start, rest)) = place else {
        return (None, message.trim_end().to_string());
    };
    // No two nodes start at one place, and what no node starts at is the document's end.
    let end = forms.iter().find_map(|f| f.starting_at(start)).map_or(start, |n| n.end);
    let words = match rest.strip_prefix(&text[start..end]) {
        _ if !before.is_empty() => format!("{before}{rest}"),
        Some(words) => words.to_string(),
        None => rest.split_once('\n').map_or("", |(_, words)| words).to_string(),
    };
    (Some((start, end)), words.trim().to_string())
}

/// The byte at a line and a character, both counted from 1.
fn byte(text: &str, line: usize, column: usize) -> Option<usize> {
    let start = match line.checked_sub(2) {
        None => 0,
        Some(before) => text.match_indices('\n').nth(before)?.0 + 1,
    };
    let rest = text[start..].char_indices().map(|(i, _)| start + i);
    rest.chain([text.len()]).nth(column.checked_sub(1)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::syntax::read;

    #[test]
    fn takes_an_error_apart() {
        let text = "(a)\n  (é (b\n c))";
        let forms = read(text);
        assert_eq!(
            of_message("In 2:6-3:3 of main.egg: (b\n c)\nUnbound symbol b", text, &forms),
            (Some((10, 16)), "Unbound symbol b".to_string()),
        );
        assert_eq!(range(text, 10, 16)["start"], json!({ "line": 1, "character": 5 }));
        assert_eq!(
            of_message("In 3:5-5 of main.egg: \nparse error: unexpected end of file", text, &forms),
            (Some((17, 17)), "parse error: unexpected end of file".to_string()),
        );
        assert_eq!(
            of_message("In 1:1-3 of prelude.egg: (a)\nno", text, &forms),
            (None, "In 1:1-3 of prelude.egg: (a)\nno".to_string()),
        );
        assert_eq!(
            of_message("Panic: In 1:1-3 of main.egg: (a) failed", text, &forms),
            (Some((0, 3)), "Panic: (a) failed".to_string()),
        );
    }

    #[test]
    fn counts_from_the_readers_first_line() {
        let message = "In 3:5-4:2 of main.egg: (a\n)\nPanic: In 1:2-3 of main.egg: b";
        assert_eq!(
            shown(message, 2),
            "In 1:5-2:2 of main.egg: (a\n)\nPanic: In 1:2-3 of setup.egg: b",
        );
    }
}
