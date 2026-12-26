//! What the editor asks, answered from the compiler's own tables and `uiua::lsp`, as Uiua's
//! language server answers it. That server is built on tokio and files, so its answers are put
//! together here.
//!
//! The document is compiled, never run: with `PreEvalMode::Lazy` the compiler evaluates no
//! constant expressions (under a fill it still folds pure, bounded ones, at most 40 ms each).
//! Expanding a code macro and `comptime` would run the reader's code, so a document with one is
//! only parsed: its syntax errors and the glyphs' documentation, without its own names.

use serde_json::{Value as Json, json};
use uiua::{
    BindingKind, CONSTANTS, CodeSpan, Compiler, InputSrc, Inputs, PreEvalMode, PrimDoc,
    PrimDocFragment, PrimDocLine, Primitive, SafeSys, Sp, SpanKind, Spans, Token,
    format::{FormatConfig, format_str},
    lsp::BindingDocsKind,
};

use crate::place;

/// LSP's completion item kinds.
const FUNCTION: u32 = 3;
const MODULE: u32 = 9;
const CONSTANT: u32 = 21;

pub struct Analysis {
    text: String,
    compiler: Compiler,
    diagnostics: Vec<Json>,
    spans: Spans,
}

/// Whether compiling `text` runs parts of it: a code macro (`^`), `comptime` or `quote`.
fn runs_at_compile_time(text: &str) -> bool {
    let (tokens, _, _) = uiua::lex(text, InputSrc::Str(0), &mut Inputs::default());
    tokens.iter().any(|token| {
        matches!(
            token.value,
            Token::Placeholder(None) | Token::Glyph(Primitive::Comptime | Primitive::Quote)
        )
    })
}

/// Whether a function of Uiua's own is written as a word, such as `reverse` or `&p`.
fn is_word(token: &str) -> bool {
    token.starts_with(|c: char| c.is_ascii_alphabetic() || c == '&')
}

impl Analysis {
    pub fn new(text: &str) -> Self {
        let mut compiler = Compiler::with_backend(SafeSys::default());
        compiler.pre_eval_mode(PreEvalMode::Lazy);
        let mut diagnostics = Vec::new();
        let remarks = if runs_at_compile_time(text) {
            let (_, errors, remarks) =
                uiua::parse(text, InputSrc::Str(0), &mut Inputs::default());
            diagnostics.extend(errors.iter().filter_map(|error| {
                place::diagnostic(text, &error.span, 1, &error.value.to_string())
            }));
            remarks
        } else {
            if let Err(error) = compiler.load_str(text) {
                diagnostics = place::error_diagnostics(text, &error);
            }
            compiler.take_diagnostics().into_iter().collect()
        };
        diagnostics.extend(remarks.iter().filter_map(|remark| place::remark(text, remark)));
        let spans = Spans::with_compiler(text, &compiler);
        Self {
            text: text.to_string(),
            compiler,
            diagnostics,
            spans,
        }
    }

    pub fn diagnostics(&self) -> Json {
        json!(self.diagnostics)
    }

    /// The text at a place in the document. The compiler does not have it of one that is only
    /// parsed.
    fn str(&self, span: &CodeSpan) -> &str {
        self.text.get(span.byte_range()).unwrap_or_default()
    }

    /// What stands at a place: the spans it is in, then the names that end there. A glyph is found
    /// at its start alone, as the next one follows without a space.
    fn at(&self, line: usize, column: usize) -> impl Iterator<Item = &Sp<SpanKind>> {
        let spans = || self.spans.spans.iter().filter(|s| place::in_document(&s.span).is_some());
        let within = spans().filter(move |s| s.span.contains_line_col(line, column));
        let ending = spans().filter(move |s| {
            s.span.contains_line_col_end(line, column)
                && !s.span.contains_line_col(line, column)
                && (matches!(s.value, SpanKind::Ident { .. }) || is_word(self.str(&s.span)))
        });
        within.chain(ending)
    }

    pub fn hover(&self, line: u32, character: u32) -> Option<String> {
        let (line, column) = place::from_lsp(&self.text, line, character);
        for found in self.at(line, column) {
            match &found.value {
                SpanKind::Primitive(primitive, _) | SpanKind::PrimArgs(primitive) => {
                    return Some(primitive_markdown(*primitive));
                }
                SpanKind::Obverse(_) => return Some(primitive_markdown(Primitive::Obverse)),
                SpanKind::Ident {
                    docs: Some(docs), ..
                } => {
                    let name = self.str(&found.span).to_string();
                    let head = match &docs.kind {
                        BindingDocsKind::Function { sig, .. } => format!("{name} {sig}"),
                        BindingDocsKind::Constant(Some(value)) => {
                            let shown = value.show();
                            if shown.len() < 250 {
                                format!("{name}\n{shown}")
                            } else {
                                format!("{name}\n{}", value.shape_string())
                            }
                        }
                        _ => name,
                    };
                    let mut text = format!("```uiua\n{head}\n```");
                    if let Some(comment) = &docs.meta.comment {
                        if let Some(Ok(sig)) = &comment.sig {
                            text.push_str(&format!("\n\n`{sig}`"));
                        }
                        text.push_str(&format!("\n\n{}", comment.text));
                    }
                    return Some(text);
                }
                _ => {}
            }
        }
        // A function in parentheses: its signature.
        let meta = self.compiler.code_meta();
        (meta.function_sigs.iter())
            .filter(|(span, decl)| {
                decl.inline
                    && place::in_document(span).is_some()
                    && span.contains_line_col(line, column)
            })
            .min_by_key(|(span, _)| span.byte_range().len())
            .map(|(_, decl)| format!("```uiua\n{}\n```", decl.sig))
    }

    pub fn completion(&self, line: u32, character: u32) -> Json {
        let (line, column) = place::from_lsp(&self.text, line, character);
        let Some(found) = (self.spans.spans.iter())
            .find(|s| s.span.contains_line_col_end(line, column) && place::in_document(&s.span).is_some())
        else {
            return json!([]);
        };
        if matches!(
            found.value,
            SpanKind::Ident { original: true, .. } | SpanKind::String | SpanKind::Comment
        ) {
            return json!([]);
        }
        let assembly = self.compiler.assembly();
        let mut items = Vec::new();

        // The document's own names, and a module's members after its dot.
        for (span, completions) in &self.compiler.code_meta().completions {
            if place::in_document(span).is_none() || !span.contains_line_col_end(line, column) {
                continue;
            }
            for completion in completions {
                let binding = &assembly.bindings[completion.index];
                let range = if completion.replace {
                    place::range(&self.text, span)
                } else {
                    let mut end = span.clone();
                    end.start = end.end;
                    place::range(&self.text, &end)
                };
                let mut item = json!({
                    "label": completion.text,
                    "kind": match &binding.kind {
                        BindingKind::Const(_) => CONSTANT,
                        BindingKind::Module(_) | BindingKind::Scope(_) => MODULE,
                        _ => FUNCTION,
                    },
                    "detail": binding.kind.sig().map(|s| s.to_string()).unwrap_or_default(),
                    "textEdit": { "range": range, "newText": completion.text },
                });
                // Without a comment the member is left out: `null` is no documentation.
                if let Some(comment) = &binding.meta.comment {
                    item["documentation"] = json!(comment.text.to_string());
                }
                items.push(item);
            }
        }

        // The names of Uiua's functions: the glyph takes the name's place.
        let range = place::range(&self.text, &found.span);
        let token = self.str(&found.span);
        if !is_word(token) {
            return json!(items);
        }
        for primitive in Primitive::non_deprecated().filter(|p| p.name().starts_with(token)) {
            let new = primitive
                .glyph()
                .map_or_else(|| primitive.name().to_string(), |c| c.to_string());
            let signature = primitive.sig().map(|s| format!("{s} ")).unwrap_or_default();
            items.push(json!({
                "label": match primitive.glyph() {
                    Some(glyph) => format!("{} {glyph}", primitive.name()),
                    None => primitive.name().to_string(),
                },
                "kind": if primitive.is_constant() { CONSTANT } else { FUNCTION },
                "detail": format!("{signature}{}", PrimDoc::from(primitive).short_text()),
                "filterText": primitive.name(),
                "sortText": format!("{}{}", u8::from(primitive.glyph().is_none()), primitive.name()),
                "textEdit": { "range": range, "newText": new },
            }));
        }
        for constant in CONSTANTS.iter().filter(|c| c.name.starts_with(token)) {
            items.push(json!({
                "label": constant.name,
                "kind": CONSTANT,
                "detail": constant.doc(),
                "sortText": format!("2{}", constant.name),
                "textEdit": { "range": range, "newText": constant.name },
            }));
        }
        json!(items)
    }

    pub fn definition(&self, line: u32, character: u32) -> Option<Json> {
        let (line, column) = place::from_lsp(&self.text, line, character);
        let found = self.at(line, column).find_map(|s| match &s.value {
            SpanKind::Ident {
                docs: Some(docs), ..
            } => Some(&docs.src_span),
            _ => None,
        })?;
        Some(place::range(&self.text, place::in_document(found)?))
    }
}

/// The formatter's text. A `##` comment asks Uiua's formatter for the program's result, for
/// which it would run the program: such lines pass through it as plain comments and are put
/// back, since only Run runs the reader's code.
pub fn format(text: &str) -> Option<String> {
    const MARK: &str = "# \u{e000}";
    let mut kept = Vec::new();
    let guarded: Vec<String> = text
        .split('\n')
        .map(|line| match output_comment(line) {
            Some(at) => {
                kept.push(line[at..].to_string());
                format!("{}{MARK}{}", &line[..at], kept.len() - 1)
            }
            None => line.to_string(),
        })
        .collect();
    let mut formatted = format_str(&guarded.join("\n"), &FormatConfig::default())
        .ok()?
        .output;
    for (i, comment) in kept.iter().enumerate().rev() {
        formatted = formatted.replace(&format!("{MARK}{i}"), comment);
    }
    Some(formatted)
}

/// Where a `##` comment starts in a line: outside of strings and characters.
fn output_comment(line: &str) -> Option<usize> {
    let mut chars = line.char_indices().peekable();
    let mut string = false;
    if line.trim_start().starts_with("$ ") {
        return None;
    }
    while let Some((at, c)) = chars.next() {
        match c {
            '\\' if string => {
                chars.next();
            }
            '"' => string = !string,
            '@' if !string => {
                if chars.next().is_some_and(|(_, c)| c == '\\') {
                    chars.next();
                }
            }
            '#' if !string => return line[at..].starts_with("##").then_some(at),
            _ => {}
        }
    }
    None
}

/// A link of the documentation, which stands on Uiua's website: `/tutorial/Inverses` a page there,
/// `#uns` a place on the page of the glyph that it names.
fn absolute(url: &str) -> String {
    const SITE: &str = "https://www.uiua.org";
    let url = url.replace(' ', "%20");
    if let Some(place) = url.strip_prefix('#') {
        let page = place.strip_suffix('s').unwrap_or(place);
        return format!("{SITE}/docs/{page}#{place}");
    }
    if url.starts_with('/') {
        return format!("{SITE}{url}");
    }
    url
}

fn fragment(text: &mut String, fragment: &PrimDocFragment) {
    match fragment {
        PrimDocFragment::Text(s) => text.push_str(s),
        PrimDocFragment::Code(s) => text.push_str(&format!("`{s}`")),
        PrimDocFragment::Emphasis(s) => text.push_str(&format!("*{s}*")),
        PrimDocFragment::Strong(s) => text.push_str(&format!("**{s}**")),
        PrimDocFragment::Link { text: name, url } => {
            text.push_str(&format!("[{name}]({})", absolute(url)))
        }
        PrimDocFragment::Primitive { prim, named } => {
            // Two spans of code side by side would read as one.
            if text.ends_with('`') {
                text.push(' ');
            }
            text.push_str(&if *named {
                format!("`{}`", prim.format())
            } else {
                format!("`{prim}`")
            });
        }
    }
}

/// Uiua's own documentation of a glyph, its examples as code (not run here).
fn primitive_markdown(primitive: Primitive) -> String {
    let signature = primitive.sig().map(|s| format!(" {s}")).unwrap_or_default();
    let mut text = format!("```uiua\n{}{signature}\n```\n\n", primitive.format());
    let doc = PrimDoc::from(primitive);
    for f in &doc.short {
        fragment(&mut text, f);
    }
    for line in &doc.lines {
        text.push_str("\n\n");
        match line {
            PrimDocLine::Text(fragments) => fragments.iter().for_each(|f| fragment(&mut text, f)),
            PrimDocLine::Example(example) => {
                text.push_str(&format!("```uiua\n{}\n```", example.input()));
            }
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_editor_runs_nothing_of_the_reader() {
        // Each would never end if it ran.
        for text in [
            "F‼ ←^ ⍢(+1|1) 0\nF‼⇌⇌",
            "comptime(⍢(+1|1) 0)",
            "x ← ⍢(+1|1) 0\nx",
        ] {
            assert_eq!(Analysis::new(text).diagnostics(), json!([]), "{text}");
        }
        assert_eq!(format("rev 1_2 ## 2_1\n").unwrap(), "⇌ 1_2 ## 2_1\n");
    }

    #[test]
    fn columns_are_utf_16_units() {
        let text = "\"😀\" nope";
        let error = &Analysis::new(text).diagnostics()[0];
        assert_eq!(error["range"]["start"]["character"], 5);
        let at = |text: &str, character| Analysis::new(text).hover(0, character);
        assert!(at("\"😀\" ⇌", 5).unwrap().contains("⇌ reverse"));
    }

    #[test]
    fn a_name_is_found_at_both_of_its_ends() {
        let document = Analysis::new("Foo ← ×2\nG ← (Foo⇌ Foo 3)\n&p Foo");
        let foo = |character| document.definition(1, character).map(|d| d["start"]["line"].clone());
        assert_eq!([5, 8, 10, 13].map(foo), [(); 4].map(|()| Some(json!(0))));
        assert_eq!(foo(9), None);
        assert!(document.hover(1, 13).unwrap().contains("Foo"));
        assert_eq!(document.definition(2, 6).unwrap()["start"]["line"], 0);
        assert!(document.hover(2, 2).unwrap().contains("&p"));
        // Between a name and a glyph the glyph, which has documentation of its own.
        assert!(document.hover(1, 8).unwrap().contains("reverse"));
    }

    #[test]
    fn a_document_with_a_code_macro_has_completion_and_hover() {
        let document = Analysis::new("F‼ ←^ ⍢(+1|1) 0\nBaz ← ⇌1\nre");
        assert!(document.hover(1, 6).unwrap().contains("⇌ reverse"));
        let items = document.completion(2, 2);
        assert!(items.as_array().unwrap().iter().any(|i| i["textEdit"]["newText"] == "⇌"));
        assert_eq!(document.completion(1, 2), json!([]));
    }

    #[test]
    fn links_in_the_documentation_lead_to_uiuas_website() {
        let mut found = 0;
        for primitive in Primitive::non_deprecated() {
            for link in primitive_markdown(primitive).split("](").skip(1) {
                found += 1;
                let url = &link[..link.find(')').unwrap()];
                assert!(url.starts_with("https://") && !url.contains(' '), "{primitive}: {url}");
            }
        }
        assert!(found > 10);
        assert!(primitive_markdown(Primitive::Un).contains("(https://www.uiua.org/docs/un#uns)"));
    }

    #[test]
    fn a_name_completes_to_its_glyph_and_to_the_documents_own() {
        let items = Analysis::new("rev").completion(0, 3);
        assert_eq!(items[0]["textEdit"]["newText"], "⇌");
        let items = Analysis::new("Twice ← ×2\nTwi").completion(1, 3);
        assert_eq!(items[0]["label"], "Twice");
        assert_eq!(items[0].get("documentation"), None);
        let items = Analysis::new("# Doubles\nTwice ← ×2\nTwi").completion(2, 3);
        assert_eq!(items[0]["documentation"], "Doubles");
    }
}
