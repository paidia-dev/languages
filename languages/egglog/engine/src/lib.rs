//! egglog as the two workers of its package use it: `analyse` type-checks a document for the
//! language worker and runs nothing, `run` runs a program, and `graph` gives the e-graph the last
//! run left. Answers cross as JSON; wasm-bindgen writes the glue (`--target no-modules`).
//!
//! The language is egglog with its project's own extensions (`egglog-experimental`: rationals,
//! `for`, `with-ruleset`, schedulers, `multi-extract`), as the project's web demo has it.

use wasm_bindgen::prelude::*;

pub mod editor;
pub mod graph;
pub mod language;
pub mod place;
pub mod run;
pub mod syntax;
pub mod warnings;

/// The document's name in messages.
pub const FILE: &str = "main.egg";

/// A panic is an exception with its message, not a bare trap. The instance is then spent.
#[wasm_bindgen(start)]
fn start() {
    std::panic::set_hook(Box::new(|info| {
        let message = (info.payload().downcast_ref::<String>().map(String::as_str))
            .or_else(|| info.payload().downcast_ref::<&str>().copied());
        wasm_bindgen::throw_str(message.unwrap_or("egglog stopped"));
    }));
}

/// The document's diagnostics and names, as JSON (`editor::analyse`).
#[wasm_bindgen]
pub fn analyse(text: &str) -> String {
    editor::analyse(text).to_string()
}

/// Runs a program after `prelude`. The first `first_line` lines are the page's, not the reader's.
/// `write(kind, text)` gets each answer as its command gives it; the result is JSON (`run::run`).
#[wasm_bindgen]
pub fn run(prelude: &str, text: &str, first_line: usize, write: &js_sys::Function) -> String {
    let write = write.clone();
    run::run(prelude, text, first_line, move |kind, text| {
        let _ = write.call2(&JsValue::NULL, &JsValue::from(kind), &JsValue::from(text));
    })
    .to_string()
}

/// The e-graph of the last run, as JSON (`graph::graph`).
#[wasm_bindgen]
pub fn graph() -> String {
    run::last(graph::graph).to_string()
}
