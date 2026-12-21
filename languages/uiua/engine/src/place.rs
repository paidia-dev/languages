//! Places: Uiua counts lines and characters from 1, LSP lines from 0 and UTF-16 units.

use serde_json::{Value as Json, json};
use uiua::{CodeSpan, InputSrc, Loc, Span, UiuaError};

/// Uiua's line and column of an LSP position.
pub fn from_lsp(text: &str, line: u32, character: u32) -> (usize, usize) {
    let source = text.split('\n').nth(line as usize).unwrap_or_default();
    let mut rest = character as usize;
    let mut column = 1;
    for c in source.chars() {
        if rest == 0 {
            break;
        }
        rest = rest.saturating_sub(c.len_utf16());
        column += 1;
    }
    (line as usize + 1, column)
}

fn position(text: &str, loc: Loc) -> Json {
    let end = (loc.byte_pos as usize).min(text.len());
    let before = text.get(..end).unwrap_or(text);
    let start = before.rfind('\n').map_or(0, |i| i + 1);
    json!({
        "line": before.matches('\n').count(),
        "character": before[start..].encode_utf16().count(),
    })
}

/// The LSP range of a span of `text`.
pub fn range(text: &str, span: &CodeSpan) -> Json {
    json!({ "start": position(text, span.start), "end": position(text, span.end) })
}

/// The span in the document itself: of a macro's expansion, the call that made it.
pub fn in_document(span: &CodeSpan) -> Option<&CodeSpan> {
    match &span.src {
        InputSrc::Str(_) => Some(span),
        InputSrc::Macro(span) => in_document(span),
        _ => None,
    }
}

/// An LSP diagnostic, if its span is in the document.
pub fn diagnostic(text: &str, span: &CodeSpan, severity: u32, message: &str) -> Option<Json> {
    let range = range(text, in_document(span)?);
    Some(json!({ "range": range, "severity": severity, "source": "uiua", "message": message }))
}

/// Where an error is: its own span, or the innermost call that has one.
pub fn of_error<'a>(error: &'a UiuaError, span: &'a Span) -> Option<&'a CodeSpan> {
    match span {
        Span::Code(span) => in_document(span),
        Span::Builtin => error.meta.trace.iter().find_map(|frame| match &frame.span {
            Span::Code(span) => in_document(span),
            Span::Builtin => None,
        }),
    }
}

/// LSP diagnostics of an error and of those that came with it.
pub fn error_diagnostics(text: &str, error: &UiuaError) -> Vec<Json> {
    use uiua::UiuaErrorKind::*;
    let one = |span: Option<&CodeSpan>, message: String| {
        let range = span.map_or_else(
            || json!({ "start": { "line": 0, "character": 0 }, "end": { "line": 0, "character": 0 } }),
            |s| range(text, s),
        );
        json!({ "range": range, "severity": 1, "source": "uiua", "message": message })
    };
    let mut found = match &*error.kind {
        Parse(errors, _) => errors
            .iter()
            .map(|e| one(in_document(&e.span), e.value.to_string()))
            .collect(),
        Run { message, .. } => vec![one(of_error(error, &message.span), message.value.clone())],
        Throw(value, span, _) => vec![one(of_error(error, span), value.format())],
        Timeout(span, _) => vec![one(of_error(error, span), error.to_string())],
        _ => vec![one(None, error.to_string())],
    };
    for other in &error.meta.multi {
        found.extend(error_diagnostics(text, other));
    }
    found
}
