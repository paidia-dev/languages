//! Typst's server: LSP for the editor and three outputs, by hand (the framework's docs/protocol.md §3–§5).
//! `Server::handle` takes one JSON-RPC message and returns the messages to send, in order:
//! no I/O, so `cargo test` drives it as the host would.
//!
//! Requests are answered at once, one after another, so a `$/cancelRequest` always comes
//! after its answer and is ignored. A compile that takes too long is the host's timeout,
//! which restarts the worker.

use std::collections::HashMap;

use serde_json::{Value, json};
use typst::diag::{Severity, SourceDiagnostic};
use typst_layout::PagedDocument;
use typst::syntax::{
    DiagSpanKind, FileId, LinkedNode, Side, Source, SyntaxKind, ast, ast::AstNode,
};
use typst::text::Font;
use typst::{World, WorldExt};
use typst_ide::{CompletionKind, Definition, Tooltip, autocomplete, definition, tooltip};

use crate::words;
use crate::world::{Now, PlaygroundWorld, Shared, file_id};

const NAME: &str = "typst";
const PROTOCOL_VERSION: u32 = 1;

const METHOD_NOT_FOUND: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;
const SERVER_NOT_INITIALIZED: i64 = -32002;

/// The result of compiling a document: its pages, if it has any, and what Typst said.
struct Compiled {
    document: Option<PagedDocument>,
    diagnostics: Vec<SourceDiagnostic>,
    world: PlaygroundWorld,
    /// The line at which the reader's code starts.
    first_line: usize,
}

struct Document {
    version: i64,
    source: Source,
    /// The compile of the current text; dropped by every change.
    compiled: Option<Compiled>,
}

/// What `playground/documentContext` tells of a document.
#[derive(Clone, Default)]
struct Context {
    first_line: usize,
    /// The files beside the code.
    files: Vec<Source>,
}

#[derive(Default)]
pub struct Server {
    documents: HashMap<String, Document>,
    /// By uri: told before the text it is for.
    contexts: HashMap<String, Context>,
    fonts: Vec<Font>,
    aliases: Vec<(String, String)>,
    shared: Option<Shared>,
    now: Now,
    initialized: bool,
}

type Answer = Result<Value, (i64, String)>;

/// The file name of a document's uri: `playground:///id/name.typ` is `name.typ`.
fn file_name(uri: &str) -> &str {
    let name = uri.rsplit('/').next().unwrap_or_default();
    if name.is_empty() { "main.typ" } else { name }
}

fn position(source: &Source, byte: usize) -> Value {
    let lines = source.lines();
    let line = lines.byte_to_line(byte).unwrap_or(0);
    let start = lines.line_to_byte(line).unwrap_or(0);
    let character = match (lines.byte_to_utf16(byte), lines.byte_to_utf16(start)) {
        (Some(at), Some(from)) => at - from,
        _ => 0,
    };
    json!({ "line": line, "character": character })
}

fn range(source: &Source, bytes: std::ops::Range<usize>) -> Value {
    json!({ "start": position(source, bytes.start), "end": position(source, bytes.end) })
}

/// A byte offset in the source for an LSP position (UTF-16 columns), clamped to its line.
fn offset(source: &Source, position: &Value) -> usize {
    let lines = source.lines();
    let len = source.text().len();
    let line = position["line"].as_u64().unwrap_or(0) as usize;
    let character = position["character"].as_u64().unwrap_or(0) as usize;
    let Some(start) = lines.line_to_byte(line) else { return len };
    let end = lines.line_to_byte(line + 1).unwrap_or(len);
    let base = lines.byte_to_utf16(start).unwrap_or(0);
    let at = lines.utf16_to_byte(base + character).unwrap_or(end);
    at.clamp(start, end)
}

fn notification(method: &str, params: Value) -> String {
    json!({ "jsonrpc": "2.0", "method": method, "params": params }).to_string()
}

fn done(status: &str, items: Vec<Value>) -> Value {
    json!({ "status": status, "items": items })
}

fn plain(text: &str) -> Value {
    json!({ "kind": "text/plain", "data": text })
}

/// Typst's own warnings about a font family the package does not have: the defaults of the
/// language (a body, a monospace and a math font) are not in the fonts a package may ship.
fn is_font_default_warning(d: &SourceDiagnostic) -> bool {
    d.severity == Severity::Warning
        && d.message.strip_prefix("unknown font family: ").is_some_and(|family| {
            ["libertinus serif", "new computer modern", "dejavu sans mono", "new computer modern math"]
                .contains(&family)
        })
}

/// How many compiles a result that none of them used is kept, as Typst's own `watch` has it.
/// Without an end the memory grows with every keystroke.
const KEPT_COMPILES: usize = 10;

/// Compiles the document with the files beside it.
fn compile(world: PlaygroundWorld, first_line: usize) -> Compiled {
    let typst::diag::Warned { output, warnings } = typst::compile::<PagedDocument>(&world);
    let mut diagnostics: Vec<SourceDiagnostic> = Vec::new();
    let document = match output {
        Ok(document) => Some(document),
        Err(errors) => {
            diagnostics.extend(errors);
            None
        }
    };
    diagnostics.extend(warnings.into_iter().filter(|w| !is_font_default_warning(w)));
    diagnostics.extend(document.iter().flat_map(|document| words::undrawn(document, &world)));
    comemo::evict(KEPT_COMPILES);
    Compiled { document, diagnostics, world, first_line }
}

/// A diagnostic as LSP's: in the document at its range, elsewhere at the start of the reader's code
/// with its file's name in front.
fn lsp_diagnostic(compiled: &Compiled, d: &SourceDiagnostic) -> Value {
    let world = &compiled.world;
    let source = world.main_source();
    let file: Option<FileId> = match d.span.get() {
        DiagSpanKind::Detached => None,
        DiagSpanKind::Number { id, .. } | DiagSpanKind::Range { id, .. } => Some(id),
    };
    let mut message = d.message.to_string();
    for hint in &d.hints {
        message.push_str("\nhint: ");
        message.push_str(&hint.v);
    }
    if d.message == "no font could be found" {
        message.push_str("\nhint: this package has no font for it (maths needs a font with a MATH table)");
    }
    let bytes = match file {
        Some(id) if id == world.main() => world.range(d.span),
        Some(id) => {
            message = format!("{}: {message}", id.vpath().get_without_slash());
            None
        }
        None => None,
    };
    let bytes = bytes.unwrap_or_else(|| {
        let start = source.lines().line_to_byte(compiled.first_line).unwrap_or(0);
        start..start
    });
    let severity = if d.severity == Severity::Error { 1 } else { 2 };
    json!({ "range": range(&source, bytes), "severity": severity, "message": message, "source": NAME })
}

fn completion_kind(kind: &CompletionKind) -> u32 {
    match kind {
        CompletionKind::Syntax => 14,
        CompletionKind::Func => 3,
        CompletionKind::Type => 7,
        CompletionKind::Param => 5,
        CompletionKind::Constant => 21,
        CompletionKind::Path => 17,
        CompletionKind::Package => 9,
        CompletionKind::Label => 18,
        CompletionKind::Font => 1,
        CompletionKind::Symbol(_) => 12,
    }
}

fn lsp_diagnostics(compiled: &Compiled) -> Vec<Value> {
    compiled.diagnostics.iter().map(|d| lsp_diagnostic(compiled, d)).collect()
}

/// The headings of a document, nested by depth.
fn outline(source: &Source) -> Vec<Value> {
    fn walk(node: &LinkedNode, found: &mut Vec<(usize, String, std::ops::Range<usize>)>) {
        if node.kind() == SyntaxKind::Heading {
            if let Some(heading) = node.cast::<ast::Heading>() {
                let label = heading.body().to_untyped().full_text();
                found.push((heading.depth().get(), label.trim().to_string(), node.range()));
            }
        }
        for child in node.children() {
            walk(&child, found);
        }
    }
    let mut found = Vec::new();
    walk(&LinkedNode::new(source.root()), &mut found);

    // A stack of open headings: a deeper heading is a child of the last shallower one.
    struct Open {
        depth: usize,
        label: String,
        range: std::ops::Range<usize>,
        children: Vec<Value>,
    }
    fn close(open: Open, source: &Source) -> Value {
        let mut node = json!({ "label": open.label, "range": range(source, open.range) });
        if !open.children.is_empty() {
            node["children"] = Value::Array(open.children);
        }
        node
    }
    let mut roots: Vec<Value> = Vec::new();
    let mut stack: Vec<Open> = Vec::new();
    let pop = |stack: &mut Vec<Open>, roots: &mut Vec<Value>| {
        if let Some(top) = stack.pop() {
            let node = close(top, source);
            match stack.last_mut() {
                Some(parent) => parent.children.push(node),
                None => roots.push(node),
            }
        }
    };
    for (depth, label, bytes) in found {
        while stack.last().is_some_and(|top| top.depth >= depth) {
            pop(&mut stack, &mut roots);
        }
        stack.push(Open { depth, label, range: bytes, children: Vec::new() });
    }
    while !stack.is_empty() {
        pop(&mut stack, &mut roots);
    }
    roots
}

impl Server {
    pub fn add_font(&mut self, data: Vec<u8>) {
        self.fonts.extend(Font::iter(typst::foundations::Bytes::new(data)));
        self.shared = None;
    }

    /// `name` also names the fonts of `family` (see `Shared::new`).
    pub fn add_alias(&mut self, name: &str, family: &str) {
        self.aliases.push((name.to_string(), family.to_string()));
        self.shared = None;
    }

    pub fn set_clock(&mut self, now: Now) {
        self.now = now;
    }

    fn shared(&mut self) -> Shared {
        let (fonts, aliases) = (&self.fonts, &self.aliases);
        self.shared.get_or_insert_with(|| Shared::new(fonts.clone(), aliases)).clone()
    }

    /// One message in, the messages to send out.
    pub fn handle(&mut self, message: &str) -> Vec<String> {
        let mut out = Vec::new();
        let Ok(message) = serde_json::from_str::<Value>(message) else {
            return out;
        };
        let params = &message["params"];
        match (message["method"].as_str(), message.get("id")) {
            (Some(method), Some(id)) => {
                let answer = match self.request(method, params) {
                    Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
                    Err((code, text)) => json!({
                        "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": text },
                    }),
                };
                out.push(answer.to_string());
            }
            (Some(method), None) => self.notification(method, params, &mut out),
            // A response: this server sends no requests.
            _ => {}
        }
        out
    }

    /// Compiles a text as the document `uri`, with the files beside it.
    fn compile(&mut self, uri: &str, source: Source, first_line: Option<usize>) -> Compiled {
        let Context { first_line: told, files } = self.contexts.get(uri).cloned().unwrap_or_default();
        let world = PlaygroundWorld::new(self.shared(), self.now, source, files);
        compile(world, first_line.unwrap_or(told))
    }

    /// The compile of a document's current text, made once per text, and again once the date in it
    /// may be another.
    fn compiled(&mut self, uri: &str) -> Option<&Compiled> {
        let document = self.documents.get(uri)?;
        if !document.compiled.as_ref().is_some_and(|c| c.world.now.same_dates(self.now)) {
            let compiled = self.compile(uri, document.source.clone(), None);
            self.documents.get_mut(uri)?.compiled = Some(compiled);
        }
        self.documents.get(uri)?.compiled.as_ref()
    }

    fn publish(&mut self, uri: &str, out: &mut Vec<String>) {
        let Some(version) = self.documents.get(uri).map(|d| d.version) else { return };
        let Some(compiled) = self.compiled(uri) else { return };
        let params =
            json!({ "uri": uri, "version": version, "diagnostics": lsp_diagnostics(compiled) });
        out.push(notification("textDocument/publishDiagnostics", params));
    }

    fn notification(&mut self, method: &str, params: &Value, out: &mut Vec<String>) {
        let document = &params["textDocument"];
        let uri = document["uri"].as_str().unwrap_or_default().to_string();
        match method {
            // The document's text follows it.
            "playground/documentContext" => {
                let first_line = params["firstLine"].as_u64().unwrap_or(0) as usize;
                self.contexts.insert(uri, Context { first_line, files: files(&params["files"]) });
            }
            "textDocument/didOpen" => {
                let text = document["text"].as_str().unwrap_or_default().to_string();
                let version = document["version"].as_i64().unwrap_or(0);
                let source = Source::new(file_id(file_name(&uri)), text);
                self.documents.insert(uri.clone(), Document { version, source, compiled: None });
                self.publish(&uri, out);
            }
            // Full sync (`textDocumentSync: 1`): the last change is the whole text.
            "textDocument/didChange" => {
                let text = params["contentChanges"].as_array().and_then(|c| c.last());
                let text = text.and_then(|c| c["text"].as_str());
                let (Some(old), Some(text)) = (self.documents.get_mut(&uri), text) else { return };
                old.version = document["version"].as_i64().unwrap_or(old.version + 1);
                // An in-place edit keeps what Typst has cached of the file.
                old.source.replace(text);
                old.compiled = None;
                self.publish(&uri, out);
            }
            "textDocument/didClose" => {
                self.documents.remove(&uri);
                self.contexts.remove(&uri);
            }
            _ => {}
        }
    }

    fn request(&mut self, method: &str, params: &Value) -> Answer {
        if method == "initialize" {
            self.initialized = true;
            return Ok(json!({
                "capabilities": {
                    "textDocumentSync": 1,
                    "hoverProvider": true,
                    "definitionProvider": true,
                    "completionProvider": { "triggerCharacters": ["#", ".", "@", "(", ":", "$"] },
                    "experimental": { "playground": { "version": PROTOCOL_VERSION } },
                },
                "serverInfo": { "name": NAME, "version": env!("CARGO_PKG_VERSION") },
            }));
        }
        if !self.initialized {
            return Err((SERVER_NOT_INITIALIZED, "not initialized".into()));
        }
        match method {
            "shutdown" | "playground/reset" => Ok(Value::Null),
            "textDocument/hover" => self.hover(params),
            "textDocument/definition" => self.definition(params),
            "textDocument/completion" => self.completion(params),
            "playground/produce" => self.produce(params),
            _ => Err((METHOD_NOT_FOUND, format!("unknown method {method}"))),
        }
    }

    fn uri<'a>(&self, params: &'a Value) -> Result<&'a str, (i64, String)> {
        let uri = params["textDocument"]["uri"].as_str().unwrap_or_default();
        if self.documents.contains_key(uri) {
            Ok(uri)
        } else {
            Err((INVALID_PARAMS, format!("no open document {uri}")))
        }
    }

    fn hover(&mut self, params: &Value) -> Answer {
        let uri = self.uri(params)?;
        let Some(source) = self.documents.get(uri).map(|d| d.source.clone()) else {
            return Ok(Value::Null);
        };
        let cursor = offset(&source, &params["position"]);
        let Some(compiled) = self.compiled(uri) else { return Ok(Value::Null) };
        let found = tooltip(&compiled.world, compiled.document.as_ref(), &source, cursor, Side::After);
        Ok(match found {
            Some(Tooltip::Text(text)) => {
                json!({ "contents": { "kind": "markdown", "value": text.as_str() } })
            }
            Some(Tooltip::Code(code)) => {
                let value = format!("```typ\n{code}\n```");
                json!({ "contents": { "kind": "markdown", "value": value } })
            }
            None => Value::Null,
        })
    }

    /// Where the document binds the name at a position, or has the place that a reference means.
    fn definition(&mut self, params: &Value) -> Answer {
        let uri = self.uri(params)?.to_string();
        let Some(source) = self.documents.get(&uri).map(|d| d.source.clone()) else {
            return Ok(Value::Null);
        };
        let cursor = offset(&source, &params["position"]);
        let Some(compiled) = self.compiled(&uri) else { return Ok(Value::Null) };
        let world = &compiled.world;
        let found = [Side::After, Side::Before]
            .into_iter()
            .find_map(|side| definition(world, compiled.document.as_ref(), &source, cursor, side));
        // A name of Typst's own has no place, and a file beside the code opens nowhere.
        let Some(Definition::Span(span)) = found else { return Ok(Value::Null) };
        if span.id() != Some(world.main()) {
            return Ok(Value::Null);
        }
        Ok(world.range(span).map_or(Value::Null, |bytes| json!({ "uri": uri, "range": range(&source, bytes) })))
    }

    fn completion(&mut self, params: &Value) -> Answer {
        let uri = self.uri(params)?;
        let Some(source) = self.documents.get(uri).map(|d| d.source.clone()) else {
            return Ok(Value::Null);
        };
        let cursor = offset(&source, &params["position"]);
        let explicit = params["context"]["triggerKind"].as_u64() == Some(1);
        let Some(compiled) = self.compiled(uri) else { return Ok(Value::Null) };
        let Some((from, completions)) =
            autocomplete(&compiled.world, compiled.document.as_ref(), &source, cursor, explicit)
        else {
            return Ok(Value::Null);
        };
        let replace = range(&source, from..cursor);
        let items: Vec<Value> = completions
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let template = c.apply.as_ref().filter(|a| a.contains("${"));
                let text = match template {
                    Some(template) => snippet(template),
                    None => c.apply.as_ref().unwrap_or(&c.label).to_string(),
                };
                let mut item = json!({
                    "label": c.label.as_str(),
                    "kind": completion_kind(&c.kind),
                    "sortText": format!("{i:05}"),
                    "textEdit": { "range": replace, "newText": text },
                    "insertTextFormat": if template.is_some() { 2 } else { 1 },
                });
                if let Some(detail) = &c.detail {
                    item["detail"] = json!(detail.as_str());
                }
                item
            })
            .collect();
        Ok(json!({ "isIncomplete": false, "items": items }))
    }

    fn produce(&mut self, params: &Value) -> Answer {
        let uri = self.uri(params)?;
        let given = &params["textDocument"];
        // The text to run, where it is not the open document's.
        let own = given["text"].as_str().map(|text| {
            let source = Source::new(file_id(file_name(uri)), text.to_string());
            self.compile(uri, source, given["firstLine"].as_u64().map(|line| line as usize))
        });
        let compiled = match &own {
            Some(compiled) => compiled,
            None => self.compiled(uri).expect("an open document"),
        };
        match params["output"].as_str().unwrap_or_default() {
            "outline" => {
                let source = compiled.world.main_source();
                // Half-typed markup parses into a tree with error nodes, whose headings are
                // not the document's.
                if source.root().diagnosis().errors {
                    return Ok(errors(compiled));
                }
                let mut roots = outline(&source);
                let tree = match roots.len() {
                    0 => return Ok(done("ok", vec![plain("No headings.\n")])),
                    1 => roots.remove(0),
                    _ => json!({ "label": "Document", "children": roots }),
                };
                Ok(done("ok", vec![json!({
                    "kind": "application/vnd.playground.tree+json", "data": tree,
                })]))
            }
            "text" => {
                let Some(document) = &compiled.document else { return Ok(errors(compiled)) };
                let world = &compiled.world;
                let pages: Vec<String> =
                    document.pages().iter().map(|page| words::of(&page.frame, world)).collect();
                let text = pages.join("\n\n");
                let text = text.trim_matches('\n');
                let text = if text.is_empty() { "The document has no text." } else { text };
                Ok(done("ok", vec![plain(&format!("{text}\n"))]))
            }
            "run" => Ok(render(compiled)),
            output => Err((INVALID_PARAMS, format!("no output {output}"))),
        }
    }
}

/// The files of a `playground/documentContext`.
fn files(told: &Value) -> Vec<Source> {
    let told = told.as_array().map(Vec::as_slice).unwrap_or_default();
    told
        .iter()
        .filter_map(|f| {
            let (name, text) = (f["name"].as_str()?, f["text"].as_str()?);
            Some(Source::new(file_id(name), text.to_string()))
        })
        .collect()
}

/// The answer of an output that has nothing to show of a document with errors: Typst's reasons, so
/// that a host keeps the last good one (the framework's docs/protocol.md §5.2).
fn errors(compiled: &Compiled) -> Value {
    let errors: Vec<Value> = compiled
        .diagnostics
        .iter()
        .filter(|d| d.severity == Severity::Error)
        .map(|d| lsp_diagnostic(compiled, d))
        .collect();
    done("error", vec![json!({
        "kind": "application/vnd.playground.diagnostics+json", "data": errors,
    })])
}

/// The pages as SVG, and what Typst said; an error with no pages when it failed.
fn render(compiled: &Compiled) -> Value {
    let diagnostics = lsp_diagnostics(compiled);
    let report = (!diagnostics.is_empty()).then(|| json!({
        "kind": "application/vnd.playground.diagnostics+json", "data": diagnostics,
    }));
    match &compiled.document {
        Some(document) => {
            let options = typst_svg::SvgOptions::default();
            let mut items: Vec<Value> = document
                .pages()
                .iter()
                .map(|page| {
                    let svg = typst_svg::svg(page, &options);
                    let text = words::of(&page.frame, &compiled.world);
                    if text.is_empty() {
                        return json!({ "kind": "image/svg+xml", "data": svg });
                    }
                    json!({
                        "kind": "image/svg+xml", "data": words::titled(svg, &text), "text": text,
                    })
                })
                .collect();
            items.extend(report);
            done("ok", items)
        }
        None => done("error", report.into_iter().collect()),
    }
}

/// A template of typst-ide's (`${name}(${})`) as LSP writes one: its places numbered in their order,
/// an empty one at the end as where the cursor stays.
fn snippet(template: &str) -> String {
    let literal = |text: &str| {
        text.chars().fold(String::new(), |mut out, c| {
            if matches!(c, '\\' | '$' | '}') {
                out.push('\\');
            }
            out.push(c);
            out
        })
    };
    let mut pieces = template.split("${");
    let mut out = literal(pieces.next().unwrap_or_default());
    for (i, piece) in pieces.enumerate() {
        let (inside, after) = piece.split_once('}').unwrap_or((piece, ""));
        // `2:2` has a number already.
        let text = match inside.split_once(':') {
            Some((number, text)) if number.parse::<u8>().is_ok() => text,
            _ => inside,
        };
        let number = i + 1;
        match (text, after) {
            ("", "") => out.push_str("$0"),
            _ => out.push_str(&format!("${{{number}:{}}}", literal(text))),
        }
        out.push_str(&literal(after));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exchange(server: &mut Server, message: Value) -> Vec<Value> {
        let out = server.handle(&message.to_string());
        out.iter().map(|m| serde_json::from_str(m).unwrap()).collect()
    }

    fn started(text: &str) -> Server {
        let mut server = Server::default();
        exchange(&mut server, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }));
        exchange(&mut server, json!({
            "jsonrpc": "2.0", "method": "textDocument/didOpen",
            "params": { "textDocument": { "uri": "playground:///a/a.typ", "version": 1, "text": text } },
        }));
        server
    }

    fn produce(server: &mut Server, output: &str) -> Vec<Value> {
        exchange(server, json!({
            "jsonrpc": "2.0", "id": 2, "method": "playground/produce",
            "params": { "output": output, "textDocument": { "uri": "playground:///a/a.typ" }, "trigger": "run" },
        }))
    }

    #[test]
    fn requests_before_initialize_fail() {
        let mut server = Server::default();
        let out = exchange(&mut server, json!({ "jsonrpc": "2.0", "id": 1, "method": "shutdown" }));
        assert_eq!(out[0]["error"]["code"], SERVER_NOT_INITIALIZED);
    }

    #[test]
    fn a_syntax_error_is_a_diagnostic_with_a_range() {
        let mut server = Server::default();
        exchange(&mut server, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize" }));
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "method": "textDocument/didOpen",
            "params": { "textDocument": { "uri": "playground:///a/a.typ", "version": 3, "text": "= A\n#let x = (1, 2\n" } },
        }));
        assert_eq!(out[0]["method"], "textDocument/publishDiagnostics");
        assert_eq!(out[0]["params"]["version"], 3);
        assert_eq!(out[0]["params"]["diagnostics"][0]["severity"], 1);
    }

    #[test]
    fn a_completion_has_its_places_as_lsp_writes_them() {
        assert_eq!(snippet("import \"@${}\": ${}"), "import \"@${1:}\": $0");
        assert_eq!(snippet("$${x}$"), "\\$${1:x}\\$");
        assert_eq!(snippet("{ ${} }"), "{ ${1:} \\}");
        assert_eq!(snippet("${x}_${2:2}"), "${1:x}_${2:2}");
        assert_eq!(snippet("for ${x} in ${(a: 1)} {}"), "for ${1:x} in ${2:(a: 1)} {\\}");
    }

    #[test]
    fn headings_nest_by_depth() {
        let mut server = started("= One\n== Two\n=== Three\n== Four\n= Five\n");
        let out = produce(&mut server, "outline");
        let tree = &out[0]["result"]["items"][0]["data"];
        assert_eq!(tree["label"], "Document");
        assert_eq!(tree["children"][0]["children"].as_array().unwrap().len(), 2);
        assert_eq!(tree["children"][0]["children"][0]["children"][0]["label"], "Three");
    }

    #[test]
    fn a_document_that_does_not_parse_has_no_outline_but_an_error() {
        let mut server = started("= One\n#let x = (1, 2\n");
        let result = &produce(&mut server, "outline")[0]["result"];
        assert_eq!(result["status"], "error");
        assert_eq!(result["items"][0]["kind"], "application/vnd.playground.diagnostics+json");
        assert_eq!(result["items"][0]["data"][0]["severity"], 1);
    }

    #[test]
    fn without_fonts_a_document_still_compiles() {
        let mut server = started("= Hello\n");
        let out = produce(&mut server, "run");
        assert_eq!(out[0]["result"]["status"], "ok");
        assert_eq!(out[0]["result"]["items"][0]["kind"], "image/svg+xml");
    }

    #[test]
    fn an_empty_document_compiles() {
        let mut server = started("");
        let out = produce(&mut server, "run");
        assert_eq!(out[0]["result"]["status"], "ok");
        let outline = produce(&mut server, "outline");
        assert_eq!(outline[0]["result"]["items"][0]["kind"], "text/plain");
    }

    #[test]
    fn each_page_is_an_item() {
        let mut server = started("a\n#pagebreak()\nb\n#pagebreak()\nc\n");
        let items = produce(&mut server, "run")[0]["result"]["items"].clone();
        assert_eq!(items.as_array().unwrap().len(), 3);
    }

    #[test]
    fn columns_count_utf16_units() {
        let source = Source::new(file_id("a.typ"), "😀é\nx".into());
        // The emoji is two units and four bytes; é is one unit and two bytes.
        assert_eq!(position(&source, 4)["character"], 2);
        assert_eq!(position(&source, 6)["character"], 3);
        assert_eq!(position(&source, 7), json!({ "line": 1, "character": 0 }));
        assert_eq!(offset(&source, &json!({ "line": 0, "character": 3 })), 6);
        // Past the end of a line, or inside a surrogate pair, stays on the line.
        assert_eq!(offset(&source, &json!({ "line": 0, "character": 99 })), 7);
        assert!(offset(&source, &json!({ "line": 0, "character": 1 })) <= 4);
        assert_eq!(offset(&source, &json!({ "line": 9, "character": 0 })), 8);
    }

    #[test]
    fn the_files_beside_the_code_are_there_for_checks_and_runs() {
        let mut server = started("");
        let tell = |server: &mut Server, version: i64, files: Value| {
            let document = json!({ "uri": "playground:///a/a.typ", "version": version });
            exchange(server, json!({
                "jsonrpc": "2.0", "method": "playground/documentContext",
                "params": {
                    "textDocument": document, "files": files,
                    "firstLine": 1, "codeStart": 1, "afterLength": 0,
                },
            }));
            let text = "\n#import \"lib/a.typ\": greeting\n#greeting\n";
            let out = exchange(server, json!({
                "jsonrpc": "2.0", "method": "textDocument/didChange",
                "params": { "textDocument": document, "contentChanges": [{ "text": text }] },
            }));
            out[0]["params"]["diagnostics"].clone()
        };
        let good = json!([{ "name": "lib/a.typ", "text": "#let greeting = [Hi]" }]);
        assert_eq!(tell(&mut server, 2, good), json!([]));
        assert_eq!(produce(&mut server, "run")[0]["result"]["status"], "ok");
        // A mistake in a file is told where the reader's code starts.
        let bad = json!([{ "name": "lib/a.typ", "text": "#let greeting = 1 + [Hi]" }]);
        let said = tell(&mut server, 3, bad)[0].clone();
        assert!(said["message"].as_str().unwrap().starts_with("lib/a.typ: "));
        assert_eq!(said["range"]["start"], json!({ "line": 1, "character": 0 }));
        tell(&mut server, 4, json!([]));
        assert_eq!(produce(&mut server, "run")[0]["result"]["status"], "error");
    }

    #[test]
    fn today_is_the_readers_and_moves_on() {
        // 2026-12-25, 23:30 in UTC.
        let evening = 1_798_241_400;
        let mut server = Server::default();
        server.set_clock(Now { seconds: evening, ahead: -3600 });
        exchange(&mut server, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize" }));
        let day = |day: u8, offset: &str| format!("#assert.eq(datetime.today({offset}).day(), {day})\n");
        let text = day(25, "") + &day(26, "offset: 1");
        exchange(&mut server, json!({
            "jsonrpc": "2.0", "method": "textDocument/didOpen",
            "params": { "textDocument": { "uri": "playground:///a/a.typ", "version": 1, "text": text } },
        }));
        assert_eq!(produce(&mut server, "run")[0]["result"]["status"], "ok");
        // The same text an hour and a half later: it is the 26th here too.
        server.set_clock(Now { seconds: evening + 5400, ahead: -3600 });
        assert_eq!(produce(&mut server, "run")[0]["result"]["status"], "error");
    }

    #[test]
    fn a_run_is_of_the_text_it_brings() {
        let mut server = started("= Open\n");
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "id": 3, "method": "playground/produce",
            "params": {
                "output": "outline", "trigger": "run",
                "textDocument": { "uri": "playground:///a/a.typ", "text": "= Own\n", "firstLine": 0 },
            },
        }));
        assert_eq!(out[0]["result"]["items"][0]["data"]["label"], "Own");
        assert_eq!(produce(&mut server, "outline")[0]["result"]["items"][0]["data"]["label"], "Open");
    }

    #[test]
    fn a_bad_request_is_an_error_not_a_panic() {
        let mut server = started("a");
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "id": 4, "method": "playground/produce",
            "params": { "output": "nothing", "textDocument": { "uri": "playground:///a/a.typ" } },
        }));
        assert_eq!(out[0]["error"]["code"], INVALID_PARAMS);
        let out = exchange(&mut server, json!({
            "jsonrpc": "2.0", "id": 5, "method": "textDocument/hover", "params": {},
        }));
        assert_eq!(out[0]["error"]["code"], INVALID_PARAMS);
    }
}
