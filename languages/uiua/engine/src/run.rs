//! A run, as `uiua run` does one: the program's output as it comes, then what is left on the stack,
//! line by line as the program's lines left it. The lines of test blocks do not run.

use std::sync::Arc;

use serde_json::{Value as Json, json};
use uiua::{Compiler, RunMode, SysBackend, Uiua};

use crate::{
    backend::{Backend, STDERR},
    image,
    place::{self, Split},
};

/// How deep a program's functions may call each other. Uiua's own limit in a browser is 20.
const RECURSION_LIMIT: usize = 100;

/// Runs `hidden`, the page's lines before the reader's code, and `text`, that code. The answer has
/// `ok`; `values`, each `{ text }` or `{ svg }`; `report`, the error as Uiua words it; and
/// `diagnostics`, the compiler's own remarks and the error, at places of `text`. What Uiua says of
/// a hidden line has the place `setup.ua:<line>:<column>`.
pub fn run(
    hidden: &str,
    text: &str,
    arguments: Vec<String>,
    stdin: &str,
    write: impl Fn(u32, &str) + 'static,
) -> Json {
    let backend = Arc::new(Backend::new(stdin, write));
    let shared: Arc<dyn SysBackend> = backend.clone();
    let mut compiler = Compiler::with_backend(shared.clone());
    compiler.mode(RunMode::Normal);
    let mut runtime = Uiua::with_backend(shared)
        .with_file_path("main.ua")
        .with_args(arguments)
        .with_recursion_limit(RECURSION_LIMIT);
    let split = Split::new(hidden, text);

    let mut diagnostics = Vec::new();
    // One text, not two: Uiua tells the lines whose values are on the stack by their numbers.
    let compiled = compiler.load_str(&format!("{hidden}{text}")).map(|_| ());
    for remark in compiler.take_diagnostics() {
        let remark = split.remark(remark);
        // Of a hidden line, there is nothing for the reader to change.
        let Some(found) = place::remark(text, &remark) else {
            continue;
        };
        backend.print(STDERR, &format!("{}\n", remark.report().color(false)));
        diagnostics.push(found);
    }
    let result = compiled.and_then(|()| runtime.run_compiler(&mut compiler));
    backend.end();

    let values: Vec<Json> = runtime
        .take_stack_lines()
        .into_iter()
        .flatten()
        .map(|value| match image::svg(&value) {
            Some(svg) => json!({ "svg": svg }),
            None => json!({ "text": value.show() }),
        })
        .collect();
    let ok = result.is_ok();
    let mut report = Json::Null;
    if let Err(error) = result {
        let error = split.error(error);
        report = error.report().color(false).to_string().into();
        diagnostics.extend(place::error_diagnostics(text, &error));
    }
    json!({ "ok": ok, "values": values, "report": report, "diagnostics": diagnostics })
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    /// What the program prints on stdout and stderr, and the answer.
    fn ran(hidden: &str, text: &str) -> (String, String, Json) {
        let printed = Arc::new(Mutex::new([String::new(), String::new()]));
        let to = printed.clone();
        let answer = run(hidden, text, vec![], "", move |stream, text| {
            to.lock().unwrap()[stream as usize - 1].push_str(text);
        });
        let [out, err] = printed.lock().unwrap().clone();
        (out, err, answer)
    }

    #[test]
    fn a_failed_assertion_ends_the_run_and_test_blocks_do_not_run() {
        let (out, _, answer) = ran("", "&p 1\n⍤\"no\" =1 2\n&p 2\n5\n");
        assert_eq!((out.as_str(), &answer["ok"]), ("1\n", &json!(false)));
        assert_eq!(answer["values"], json!([]));
        let (out, _, answer) = ran("", "&p 1\n┌─╴test\n&p 2\n└─╴\n&p 3\n");
        assert_eq!((out.as_str(), &answer["ok"]), ("1\n3\n", &json!(true)));
    }

    #[test]
    fn the_compilers_remarks_are_shown() {
        let (_, err, answer) = ran("", "1\n.+1 2\n");
        assert!(err.starts_with("Warning: "), "{err}");
        assert!(err.contains("\n  at 2:1\n"), "{err}");
        assert_eq!(answer["ok"], json!(true));
        assert_eq!(answer["diagnostics"][0]["severity"], 2);
        assert_eq!(answer["diagnostics"][0]["range"]["start"]["line"], 1);
    }

    #[test]
    fn places_count_from_the_readers_first_line() {
        let hidden = "F ← ⍤\"no\"0\nG ← .+1\n";
        // The place in the hidden line is marked, and the diagnostic is at the reader's call.
        let (_, err, answer) = ran(hidden, "1\n F 5\n");
        assert_eq!(err, "", "a remark on a hidden line is not shown");
        let report = answer["report"].as_str().unwrap();
        assert!(report.starts_with("Error: no\n  at setup.ua:1:5\n1 | F ← ⍤"), "{report}");
        assert!(report.contains("in F at 2:2"), "{report}");
        assert_eq!(answer["diagnostics"][0]["range"]["start"], json!({ "line": 1, "character": 1 }));
        // An error in the reader's code; one of a hidden line alone has no place in it.
        let (_, _, answer) = ran(hidden, "1\n+ \"é\" \"a\"\n");
        let report = answer["report"].as_str().unwrap();
        assert!(report.contains("\n  at 2:1\n2 | + \"é\""), "{report}");
        assert_eq!(answer["diagnostics"][0]["range"]["start"], json!({ "line": 1, "character": 0 }));
        let (_, _, answer) = ran("⍤\"no\"0\n", "1\n");
        assert_eq!(answer["diagnostics"], json!([]));
    }

    #[test]
    fn a_character_may_be_written_in_two_parts() {
        let (out, _, _) = ran("", "&w ↙1utf₈ \"é\" 1\n&w ↘1utf₈ \"é!\" 1\n&w [200] 1\n");
        assert_eq!(out, "é!\u{fffd}");
    }
}
