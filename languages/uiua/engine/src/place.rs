//! Places: Uiua counts lines and characters from 1, LSP lines from 0 and UTF-16 units. And lines
//! of a program that its reader does not see are not counted (`Split`).

use std::path::Path;

use serde_json::{Value as Json, json};
use uiua::{
    CodeSpan, Diagnostic, DiagnosticKind, FunctionId, InputSrc, Inputs, Loc, Span, UiuaError,
    UiuaErrorKind,
};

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

/// What the text is called that holds the lines the reader does not see.
const SETUP: &str = "setup.ua";

/// What a page's tests are called (check.rs).
pub const TESTS: &str = "tests.ua";

/// The line of the tests that a span is in, counted from 0: they are the third text compiled.
pub fn line_of_tests(span: &Span) -> Option<usize> {
    let Span::Code(span) = span else { return None };
    match &span.src {
        InputSrc::Str(2) => Some(span.start.line as usize - 1),
        InputSrc::Macro(call) => line_of_tests(&Span::Code((**call).clone())),
        _ => None,
    }
}

/// The error's own words, without its place.
pub fn message(error: &UiuaError) -> String {
    match &*error.kind {
        UiuaErrorKind::Parse(errors, _) if !errors.is_empty() => errors[0].value.to_string(),
        UiuaErrorKind::Run { message, .. } => message.value.clone(),
        UiuaErrorKind::Throw(value, ..) => value.format(),
        _ => error.to_string(),
    }
}

/// An error in the page's tests: its line there and its words.
pub fn told(error: &UiuaError) -> String {
    let span = match &*error.kind {
        UiuaErrorKind::Parse(errors, _) => errors.first().map(|e| &e.span),
        UiuaErrorKind::Run { message, .. } => match &message.span {
            Span::Code(span) => Some(span),
            Span::Builtin => None,
        },
        _ => None,
    };
    match span {
        Some(span) => format!("line {}: {}", span.start.line, message(error)),
        None => message(error),
    }
}

/// The LSP diagnostic of a remark of the compiler's.
pub fn remark(text: &str, remark: &Diagnostic) -> Option<Json> {
    let Span::Code(span) = &remark.span else {
        return None;
    };
    let severity = match remark.kind {
        DiagnosticKind::Warning => 2,
        _ => 3,
    };
    diagnostic(text, span, severity, &remark.message)
}

/// Where an error is in the document: its own span, or the innermost call that has one there.
pub fn of_error<'a>(error: &'a UiuaError, span: &'a Span) -> Option<&'a CodeSpan> {
    let calls = error.meta.trace.iter().map(|frame| &frame.span);
    std::iter::once(span).chain(calls).find_map(|span| match span {
        Span::Code(span) => in_document(span),
        Span::Builtin => None,
    })
}

/// LSP diagnostics of an error and of those that came with it, but for one that is in no line of
/// the document.
pub fn error_diagnostics(text: &str, error: &UiuaError) -> Vec<Json> {
    use UiuaErrorKind::*;
    let one = |span: Option<&CodeSpan>, message: String| {
        let range = range(text, span?);
        Some(json!({ "range": range, "severity": 1, "source": "uiua", "message": message }))
    };
    let found = match &*error.kind {
        Parse(errors, _) => errors
            .iter()
            .map(|e| one(in_document(&e.span), e.value.to_string()))
            .collect(),
        Run { message, .. } => vec![one(of_error(error, &message.span), message.value.clone())],
        Throw(value, span, _) => vec![one(of_error(error, span), value.format())],
        Timeout(span, _) => vec![one(of_error(error, span), error.to_string())],
        _ => vec![one(None, error.to_string())],
    };
    let others = error.meta.multi.iter();
    (found.into_iter().flatten())
        .chain(others.flat_map(|other| error_diagnostics(text, other)))
        .collect()
}

/// A program of lines its reader does not see and the text they do, which Uiua compiles one after
/// the other. This puts what it says of a place at the line of the reader's text, or, of a hidden
/// line, at that line of `setup.ua`.
pub struct Split<'a> {
    hidden: &'a str,
    text: &'a str,
    /// The number of hidden lines.
    lines: usize,
}

impl<'a> Split<'a> {
    /// `hidden` ends with its last line's end.
    pub fn new(hidden: &'a str, text: &'a str) -> Self {
        let lines = hidden.matches('\n').count();
        Self {
            hidden,
            text,
            lines,
        }
    }

    /// What Uiua compiles first.
    pub fn first(&self) -> &str {
        self.hidden
    }

    /// What it compiles next: the reader's text below as many empty lines, since Uiua keeps apart
    /// by their numbers the lines whose values are on the stack.
    pub fn second(&self) -> String {
        "\n".repeat(self.lines) + self.text
    }

    pub fn remark(&self, mut remark: Diagnostic) -> Diagnostic {
        remark.span = self.span(remark.span);
        remark.inputs = self.inputs(&remark.inputs);
        remark
    }

    pub fn error(&self, mut error: UiuaError) -> UiuaError {
        match &mut *error.kind {
            UiuaErrorKind::Parse(errors, inputs) => {
                for error in errors {
                    error.span = self.code(error.span.clone());
                }
                **inputs = self.inputs(inputs);
            }
            UiuaErrorKind::Run {
                message,
                info,
                inputs,
            } => {
                for placed in info.iter_mut().chain([message]) {
                    placed.span = self.span(placed.span.clone());
                }
                **inputs = self.inputs(inputs);
            }
            UiuaErrorKind::Throw(_, span, inputs) | UiuaErrorKind::Timeout(span, inputs) => {
                *span = self.span(span.clone());
                **inputs = self.inputs(inputs);
            }
            _ => {}
        }
        for frame in &mut error.meta.trace {
            frame.span = self.span(frame.span.clone());
            if let Some(FunctionId::Macro(_, span)) = &mut frame.id {
                *span = self.code(span.clone());
            }
        }
        for (_, span) in &mut error.meta.infos {
            *span = span.take().map(|span| self.span(span));
        }
        for other in &mut error.meta.multi {
            *other = self.error(other.clone());
        }
        error
    }

    fn span(&self, span: Span) -> Span {
        match span {
            Span::Code(span) => Span::Code(self.code(span)),
            Span::Builtin => Span::Builtin,
        }
    }

    fn code(&self, mut span: CodeSpan) -> CodeSpan {
        match &span.src {
            InputSrc::Str(0) => span.src = InputSrc::File(Path::new(SETUP).into()),
            InputSrc::Str(2) => span.src = InputSrc::File(Path::new(TESTS).into()),
            InputSrc::Str(1) => {
                span.src = InputSrc::Str(0);
                span.start = self.loc(span.start);
                span.end = self.loc(span.end);
            }
            InputSrc::Macro(call) => span.src = InputSrc::Macro(self.code((**call).clone()).into()),
            _ => {}
        }
        span
    }

    fn loc(&self, loc: Loc) -> Loc {
        Loc {
            line: loc.line - self.lines as u16,
            col: loc.col,
            byte_pos: loc.byte_pos - self.lines as u32,
            char_pos: loc.char_pos - self.lines as u32,
        }
    }

    /// The texts of the places above.
    fn inputs(&self, inputs: &Inputs) -> Inputs {
        let mut split = inputs.clone();
        split.add_src(InputSrc::Str(0), self.text);
        split.add_src(InputSrc::File(Path::new(SETUP).into()), self.hidden);
        split.macros = (inputs.macros.iter())
            .map(|entry| (self.code(entry.key().clone()), entry.value().clone()))
            .collect();
        split
    }
}
