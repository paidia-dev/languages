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

/// An error's place in the document and its own words. egglog starts the text of an error or a
/// warning with its place and what stands there, "In 3:1-9 of main.egg: (check …)", then a new
/// line; only some errors also hold the place as data. `forms` are the document's (`syntax::read`).
pub fn of_message(
    message: &str,
    text: &str,
    forms: &[Node],
) -> (Option<(usize, usize)>, String) {
    let whole = || (None, message.trim_end().to_string());
    let place = message.strip_prefix("In ").and_then(|rest| {
        let (place, rest) = rest.split_once(&format!(" of {FILE}: "))?;
        let (start, _) = place.split_once('-')?;
        let (line, column) = start.split_once(':')?;
        let start = byte(text, line.parse().ok()?, column.parse().ok()?)?;
        Some((start, rest))
    });
    let Some((start, rest)) = place else {
        return whole();
    };
    // No two nodes start at one place, and what no node starts at is the document's end.
    let end = forms.iter().find_map(|f| f.starting_at(start)).map_or(start, |n| n.end);
    let words = match rest.strip_prefix(&text[start..end]) {
        Some(words) => words,
        None => rest.split_once('\n').map_or("", |(_, words)| words),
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
    }
}
