//! Running a program: each command in turn, its answers as it gives them.

use std::cell::RefCell;

use egglog::ast::Command;
use egglog::{EGraph, Error};
use egglog_experimental::new_experimental_egraph;
use serde_json::{Value as Json, json};

use crate::syntax::{self, Node};
use crate::{FILE, place, warnings};

thread_local! {
    /// The e-graph the last run left, also of one that an error stopped.
    static LAST: RefCell<Option<EGraph>> = const { RefCell::new(None) };
}

/// What `look` sees in the last run's e-graph.
pub fn last(look: impl FnOnce(&mut EGraph) -> Json) -> Json {
    LAST.with_borrow_mut(|last| last.as_mut().map_or(Json::Null, look))
}

/// Runs `text` after `prelude`, whose places are its own. `write` gets `out` with what a command
/// answers, `warning` with egglog's warnings, and `check` with a verdict for each `check` and
/// `fail`, on which egglog itself is silent. The result is `{ report, diagnostics }`: the error
/// that ended the run as egglog words it, and at its place in the document.
pub fn run(prelude: &str, text: &str, mut write: impl FnMut(&str, &str)) -> Json {
    warnings::hold();
    LAST.set(None);
    let forms = syntax::read(text);
    let mut egraph = new_experimental_egraph();
    let ran = program(&mut egraph, prelude, text, &forms, &mut write);
    for warning in warnings::take() {
        write("warning", &warning);
    }
    LAST.set(Some(egraph));
    match ran {
        Ok(()) => json!({ "report": null, "diagnostics": [] }),
        Err(error) => {
            let report = error.to_string();
            let (at, message) = place::of_message(&report, text, &forms);
            json!({
                "report": report.trim_end(),
                "diagnostics": [place::diagnostic(text, at, 1, &message)],
            })
        }
    }
}

fn program(
    egraph: &mut EGraph,
    prelude: &str,
    text: &str,
    forms: &[Node],
    write: &mut impl FnMut(&str, &str),
) -> Result<(), Error> {
    for command in egraph.parse_program(Some("prelude.egg".to_string()), prelude)? {
        egraph.run_program(vec![command])?;
    }
    // As egglog does: a program that does not parse does not start.
    for command in egraph.parse_program(Some(FILE.to_string()), text)? {
        let verdict = verdict(&command, text, forms);
        let ran = egraph.run_program(vec![command]);
        for warning in warnings::take() {
            write("warning", &warning);
        }
        if let Some(name) = verdict {
            let ok = ran.is_ok();
            write("check", &json!({ "name": name, "ok": ok }).to_string());
        }
        // A schedule answers with nothing.
        for output in ran?.iter().map(ToString::to_string).filter(|o| !o.is_empty()) {
            write("out", &output);
        }
    }
    Ok(())
}

/// The name of the verdict of a command that is one: its text on one line.
fn verdict(command: &Command, text: &str, forms: &[Node]) -> Option<String> {
    let span = match command {
        Command::Check(span, _) | Command::Fail(span, _) => span,
        _ => return None,
    };
    let egglog::ast::Span::Egglog(span) = span else {
        return None;
    };
    let form = forms.iter().find(|f| f.start == span.i)?;
    let words: Vec<_> = form.text(text).split_whitespace().collect();
    Some(words.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a program wrote, and its result.
    fn ran(prelude: &str, text: &str) -> (Vec<String>, Json) {
        let mut wrote = Vec::new();
        let result = run(prelude, text, |kind, text| wrote.push(format!("{kind}: {text}")));
        (wrote, result)
    }

    #[test]
    fn keeps_the_answers_before_an_error() {
        let (wrote, result) = ran(
            "(relation edge (i64 i64))",
            "(edge 1 2)\n(print-size edge)\n(check (edge 1 2))\n(check (edge 2 1))\n(print-size edge)",
        );
        assert_eq!(
            wrote,
            [
                "out: 1\n",
                "check: {\"name\":\"(check (edge 1 2))\",\"ok\":true}",
                "check: {\"name\":\"(check (edge 2 1))\",\"ok\":false}",
            ],
        );
        assert_eq!(result["diagnostics"][0]["range"]["start"], json!({ "line": 3, "character": 0 }));
    }

    #[test]
    fn a_program_that_does_not_parse_does_not_start() {
        let (wrote, result) = ran("", "(print-size)\n(extract");
        assert!(wrote.is_empty());
        assert_eq!(result["diagnostics"][0]["message"], "parse error: unexpected end of file");
    }
}
