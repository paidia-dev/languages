//! A run, as `uiua run` does one: the program's output as it comes, then what is left on the stack,
//! line by line as the program's lines left it. The lines of test blocks do not run: those are for
//! a page's tests (check.rs).

use std::{mem::take, sync::Arc};

use serde_json::{Value as Json, json};
use uiua::{Compiler, Node, RunMode, SysBackend, Uiua, UiuaResult};

use crate::{
    backend::{Backend, STDERR},
    image,
    place::{self, Split},
};

/// How deep a program's functions may call each other. Uiua's own limit in a browser is 20.
const RECURSION_LIMIT: usize = 100;

/// Compiles `text` after what was compiled before it. The answer is what runs it.
pub fn compile(compiler: &mut Compiler, text: &str) -> UiuaResult<Node> {
    compiler.load_str(text)?;
    Ok(take(&mut compiler.assembly_mut().root))
}

/// What a program runs on.
pub fn runtime(backend: Arc<dyn SysBackend>, arguments: Vec<String>) -> Uiua {
    Uiua::with_backend(backend)
        .with_file_path("main.ua")
        .with_args(arguments)
        .with_recursion_limit(RECURSION_LIMIT)
}

/// Runs `hidden`, the page's lines before the reader's code, and `text`, that code. The answer has
/// `ok`; `values`, each `{ text }` or `{ svg }`, without those that the hidden lines left and
/// `text` does not touch; `report`, the error as Uiua words it; and `diagnostics`, the compiler's
/// own remarks and the error, at places of `text`. What Uiua says of a hidden line has the place
/// `setup.ua:<line>:<column>`.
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
    let mut runtime = runtime(shared, arguments);
    let split = Split::new(hidden, text);

    let mut diagnostics = Vec::new();
    let compiled = compile(&mut compiler, split.first())
        .and_then(|setup| Ok((setup, compile(&mut compiler, &split.second())?)));
    for remark in compiler.take_diagnostics() {
        let remark = split.remark(remark);
        // Of a hidden line, there is nothing for the reader to change.
        let Some(found) = place::remark(text, &remark) else {
            continue;
        };
        backend.print(STDERR, &format!("{}\n", remark.report().color(false)));
        diagnostics.push(found);
    }
    // How many values at the bottom of the stack are the hidden lines': as many as the reader's
    // code never took.
    let mut below = usize::MAX;
    let result = compiled.and_then(|(setup, program)| {
        // Nothing runs here: the runtime gets what the code refers to.
        runtime.run_asm(compiler.finish())?;
        runtime.exec(setup)?;
        below = runtime.stack().len();
        program.into_iter().try_for_each(|node| {
            let takes = node.sig().map_or(0, |sig| sig.args());
            below = below.min(runtime.stack().len().saturating_sub(takes));
            runtime.exec(node)
        })
    });
    backend.end();

    let mut above = runtime.stack().len().saturating_sub(below);
    let mut lines = runtime.take_stack_lines();
    // From the top of the stack down: the last line first, and in a line the top is first.
    for line in lines.iter_mut().rev() {
        line.truncate(above);
        above -= line.len();
    }
    let values: Vec<Json> = lines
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
    fn a_hidden_lines_value_is_not_shown() {
        let shown = |hidden, text| {
            let (_, _, answer) = ran(hidden, text);
            let values = answer["values"].as_array().unwrap().iter();
            let values = values.map(|v| v["text"].as_str().unwrap().to_string());
            values.collect::<Vec<_>>().join(" ")
        };
        let hidden = "Double ← ×2\nDouble 21\n1\n";
        assert_eq!(shown(hidden, "Double 4\n"), "8");
        assert_eq!(shown(hidden, "# nothing\n"), "");
        // What the reader's code takes or copies from it is the reader's.
        assert_eq!(shown(hidden, "+5\n"), "6");
        assert_eq!(shown(hidden, "+\n7\n"), "43 7");
        assert_eq!(shown(hidden, ".\n"), "1 1");
        assert_eq!(shown(hidden, "◌\n"), "");
        assert_eq!(shown(hidden, "4 5\n6\n"), shown("", "4 5\n6\n"));
        // Nor is one shown beside an error, wherever that is.
        assert_eq!(shown(hidden, "5\n⍤\"no\"0\n+\n+\n"), "5");
        assert_eq!(shown("42\n⍤\"no\"0\n", "5\n"), "");
    }

    #[test]
    fn the_readers_code_sees_all_of_the_hidden_lines() {
        let hidden = "# Experimental!\n┌─╴M\n  Two ← 2\n└─╴\nTwice! ← ^0^0\nX ← +1 5\n";
        let (_, _, answer) = ran(hidden, "Twice!(+M~Two) X\n⊸(+1) 1\n");
        assert_eq!(answer["report"], Json::Null);
        assert_eq!(answer["values"][0]["text"], "10");
    }

    #[test]
    fn a_character_may_be_written_in_two_parts() {
        let (out, _, _) = ran("", "&w ↙1utf₈ \"é\" 1\n&w ↘1utf₈ \"é!\" 1\n&w [200] 1\n");
        assert_eq!(out, "é!\u{fffd}");
    }
}
