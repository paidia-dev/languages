//! A run: the program's output as it comes, then what is left on the stack, line by line as the
//! program's lines left it, as `uiua run` prints them.

use serde_json::{Value as Json, json};
use uiua::{Compiler, Uiua};

use crate::{backend::Backend, image, place};

/// How deep a program's functions may call each other. Uiua's own limit in a browser is 20.
const RECURSION_LIMIT: usize = 100;

/// Runs `text`. The answer has `ok`; `values`, each `{ text }` or `{ svg }`; `report`, the
/// error as Uiua words it; and `diagnostics`, the error and the compiler's own remarks.
pub fn run(
    text: &str,
    arguments: Vec<String>,
    stdin: &str,
    write: impl Fn(u32, &str) + 'static,
) -> Json {
    let mut compiler = Compiler::with_backend(Backend::new(stdin, write));
    let mut runtime = Uiua::with_backend(compiler.backend())
        .with_file_path("main.ua")
        .with_args(arguments)
        .with_recursion_limit(RECURSION_LIMIT);
    let result = match compiler.load_str(text) {
        Ok(compiler) => runtime.run_compiler(compiler),
        Err(error) => Err(error),
    };
    let values: Vec<Json> = runtime
        .take_stack_lines()
        .into_iter()
        .flatten()
        .map(|value| match image::svg(&value) {
            Some(svg) => json!({ "svg": svg }),
            None => json!({ "text": value.show() }),
        })
        .collect();
    let mut diagnostics = Vec::new();
    let mut report = Json::Null;
    if let Err(error) = &result {
        report = error.report().color(false).to_string().into();
        diagnostics = place::error_diagnostics(text, error);
    }
    json!({ "ok": result.is_ok(), "values": values, "report": report, "diagnostics": diagnostics })
}
