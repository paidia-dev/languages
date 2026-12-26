//! Uiua as the two workers of its package use it: `Editor` answers what the language worker
//! asks (diagnostics, hover, completion, definitions, formatting), `run` evaluates a program, `check` a
//! page's tests of one.
//! Values cross as JSON; wasm-bindgen writes the glue (`--target no-modules`).

use wasm_bindgen::prelude::*;

pub mod backend;
pub mod check;
pub mod editor;
pub mod grammar;
pub mod image;
pub mod place;
pub mod run;

/// A panic is an exception with its message, not a bare trap. The instance is then spent.
#[wasm_bindgen(start)]
fn start() {
    std::panic::set_hook(Box::new(|info| wasm_bindgen::throw_str(&info.to_string())));
}

/// The interpreter's version.
#[wasm_bindgen]
pub fn version() -> String {
    uiua::VERSION.to_string()
}

/// A document as the editor sees it, compiled once per text.
#[wasm_bindgen]
pub struct Editor(editor::Analysis);

#[wasm_bindgen]
impl Editor {
    #[wasm_bindgen(constructor)]
    pub fn new(text: &str) -> Editor {
        Editor(editor::Analysis::new(text))
    }

    /// LSP diagnostics, as JSON.
    pub fn diagnostics(&self) -> String {
        self.0.diagnostics().to_string()
    }

    /// The Markdown for the glyph or name at a place.
    pub fn hover(&self, line: u32, character: u32) -> Option<String> {
        self.0.hover(line, character)
    }

    /// LSP completion items, as JSON.
    pub fn completion(&self, line: u32, character: u32) -> String {
        self.0.completion(line, character).to_string()
    }

    /// The range that defines the name at a place, as JSON.
    pub fn definition(&self, line: u32, character: u32) -> Option<String> {
        self.0.definition(line, character).map(|r| r.to_string())
    }
}

/// The text as Uiua's formatter writes it (names become glyphs); nothing if it does not parse.
#[wasm_bindgen]
pub fn format(text: &str) -> Option<String> {
    editor::format(text)
}

/// Runs a program, with the page's `hidden` lines before it. `write(stream, text)` gets what it
/// prints as it prints it (1 stdout, 2 stderr) and the pictures of `&ims` (3, SVG); the answer is JSON (`run::run`). `&exit` throws its
/// status, a number, and the instance is then spent.
#[wasm_bindgen]
pub fn run(
    hidden: &str,
    text: &str,
    arguments: Vec<String>,
    stdin: &str,
    write: &js_sys::Function,
) -> String {
    let write = write.clone();
    run::run(hidden, text, arguments, stdin, move |stream, text| {
        let _ = write.call2(&JsValue::NULL, &JsValue::from(stream), &JsValue::from(text));
    })
    .to_string()
}

/// Runs a page's tests of a program. `tell(line)` gets what becomes of each as it ends; the answer is
/// JSON (`check::check`). `&exit` throws, as in `run`.
#[wasm_bindgen]
pub fn check(hidden: &str, text: &str, tests: &str, tell: &js_sys::Function) -> String {
    check::check(hidden, text, tests, |line| {
        let _ = tell.call1(&JsValue::NULL, &JsValue::from(line));
    })
    .to_string()
}
