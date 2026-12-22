//! Running a program: each command in turn, its answers as it gives them.

use std::cell::RefCell;
use std::sync::Arc;

use egglog::ast::{Action, Command, Schedule, Span};
use egglog::{EGraph, Error};
use serde_json::{Value as Json, json};

use crate::syntax::{self, Node, Rulesets};
use crate::{FILE, language, place, warnings};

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
/// `fail`, on which egglog itself is silent; and `schedule` before each command that runs rules,
/// which may never end. The result is `{ report, diagnostics }`: the error
/// that ended the run as egglog words it, and at its place in the document. The lines of a report
/// or a warning count from the reader's first, `first_line`; the page's before it are
/// `setup.egg`, and have no diagnostic.
pub fn run(
    prelude: &str,
    text: &str,
    first_line: usize,
    mut write: impl FnMut(&str, &str),
) -> Json {
    warnings::hold();
    LAST.set(None);
    let forms = syntax::read(text);
    let mut write = |kind: &str, text: &str| match kind {
        "warning" => write(kind, &place::shown(text, first_line)),
        _ => write(kind, text),
    };
    let mut egraph = language::running();
    let ran = program(&mut egraph, prelude, text, &forms, &mut write);
    for warning in warnings::take() {
        write("warning", &warning);
    }
    LAST.set(Some(egraph));
    let Err(report) = ran else {
        return json!({ "report": null, "diagnostics": [] });
    };
    let (at, message) = place::of_message(&report, text, &forms);
    let diagnostic = place::diagnostic(text, at, 1, &message);
    let hidden = at.is_some()
        && diagnostic["range"]["start"]["line"].as_u64() < Some(first_line as u64);
    json!({
        "report": place::shown(report.trim_end(), first_line),
        "diagnostics": if hidden { vec![] } else { vec![diagnostic] },
    })
}

fn program(
    egraph: &mut EGraph,
    prelude: &str,
    text: &str,
    forms: &[Node],
    write: &mut impl FnMut(&str, &str),
) -> Result<(), String> {
    let mut rulesets = Rulesets::default();
    for form in syntax::read(prelude) {
        rulesets.declare(prelude, &form);
    }
    let mut ahead = forms.iter().peekable();
    let words = |error: Error| error.to_string();
    for command in egraph.parse_program(Some("prelude.egg".to_string()), prelude).map_err(words)? {
        egraph.run_program(vec![command]).map_err(words)?;
    }
    // As egglog does: a program that does not parse does not start.
    for command in egraph.parse_program(Some(FILE.to_string()), text).map_err(words)? {
        let span = span(&command).cloned();
        let form = span.as_ref().and_then(|span| form(span, forms));
        // The extension's schedule panics at an unknown ruleset.
        if let (Command::UserDefined(Span::Egglog(span), ..), Some(form)) = (&command, form) {
            while let Some(before) = ahead.next_if(|before| before.start < form.start) {
                rulesets.declare(text, before);
            }
            if let Some(name) = rulesets.unknown(text, form) {
                let mut at = span.as_ref().clone();
                (at.i, at.j) = (name.start, name.end);
                let name = name.text(text).to_string();
                return Err(words(Error::NoSuchRuleset(name, Span::Egglog(Arc::new(at)))));
            }
        }
        let verdict = form
            .filter(|_| matches!(command, Command::Check(..) | Command::Fail(..)))
            .map(|form| form.text(text).split_whitespace().collect::<Vec<_>>().join(" "));
        if matches!(command, Command::RunSchedule(_) | Command::UserDefined(..)) {
            write("schedule", "");
        }
        let ran = egraph.run_program(vec![command]);
        for warning in warnings::take() {
            write("warning", &warning);
        }
        if let Some(name) = verdict {
            let ok = ran.is_ok();
            write("check", &json!({ "name": name, "ok": ok }).to_string());
        }
        let answers = ran.map_err(|error| {
            let report = words(error);
            // An error of the rules' own code can come without a place: it is the command's.
            match span {
                Some(span) if !place::has(&report) => format!("{span}\n{report}"),
                _ => report,
            }
        })?;
        // A schedule answers with nothing.
        for output in answers.iter().map(ToString::to_string).filter(|o| !o.is_empty()) {
            write("out", &output);
        }
    }
    Ok(())
}

/// Where a command stands that evaluates something. A declaration's errors have a place.
fn span(command: &Command) -> Option<&Span> {
    match command {
        Command::Check(span, _)
        | Command::Fail(span, _)
        | Command::Extract(span, ..)
        | Command::UserDefined(span, ..)
        | Command::RunSchedule(
            Schedule::Saturate(span, _)
            | Schedule::Repeat(span, ..)
            | Schedule::Run(span, _)
            | Schedule::Sequence(span, _),
        )
        | Command::Action(
            Action::Let(span, ..)
            | Action::Set(span, ..)
            | Action::Change(span, ..)
            | Action::Union(span, ..)
            | Action::Panic(span, _)
            | Action::Expr(span, _),
        ) => Some(span),
        _ => None,
    }
}

fn form<'a>(span: &Span, forms: &'a [Node]) -> Option<&'a Node> {
    let Span::Egglog(span) = span else {
        return None;
    };
    forms.iter().find(|f| f.start == span.i)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a program wrote, and its result.
    fn ran(prelude: &str, text: &str) -> (Vec<String>, Json) {
        let mut wrote = Vec::new();
        let result = run(prelude, text, 0, |kind, text| {
            if kind != "schedule" {
                wrote.push(format!("{kind}: {text}"));
            }
        });
        (wrote, result)
    }

    /// The place, line and character from 0, and the words of the error of a program.
    fn error(text: &str) -> String {
        let (_, result) = ran("", text);
        let diagnostic = &result["diagnostics"][0];
        let start = &diagnostic["range"]["start"];
        let message = diagnostic["message"].as_str().unwrap();
        format!("{}:{} {message}", start["line"], start["character"])
    }

    const COUNT: &str = "(datatype N (Num i64))\n\
                         (rewrite (Num x) (Num (+ x 1)))\n\
                         (let $a (Num 0))\n\
                         (let $b (Num 3))\n";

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
    fn a_schedule_ends_when_its_condition_holds() {
        for schedule in [
            "(run 50 :until (= $a $b))",
            "(run-schedule (repeat 50 (run :until (= $a $b))))",
            // The extension's.
            "(run-schedule (repeat 50 (run :until (= $a $b)) (eval 1)))",
            "(run-schedule (let-scheduler s (back-off)) (repeat 50 (run-with s :until (= $a $b))))",
        ] {
            let (wrote, result) = ran("", &format!("{COUNT}{schedule}\n(print-size Num)"));
            assert_eq!(result["report"], Json::Null, "{schedule}");
            assert_eq!(wrote, ["out: 7\n"], "{schedule}");
        }
        assert_eq!(
            error(&format!("{COUNT}(run-schedule (repeat 5 (run :until (nope 1)) (eval 1)))")),
            "4:36 Unbound function nope",
        );
    }

    #[test]
    fn an_unknown_ruleset_is_an_error_of_each_schedule() {
        for schedule in ["(run nope 5)", "(run-schedule nope)", "(run-schedule (run nope) (eval 1))"] {
            let error = error(schedule);
            assert!(error.ends_with(" No such ruleset: nope"), "{schedule}: {error}");
        }
        // One is known from its declaration on.
        let early = "(run-schedule (run late) (eval 1))\n(ruleset late)";
        assert_eq!(error(early), "0:19 No such ruleset: late");
    }

    #[test]
    fn a_schedule_of_the_extensions_runs_the_programs_rulesets() {
        let rules = "(relation n (i64))\n(n 0)\n(ruleset r)\n\
                     (rule ((n x) (< x 9)) ((n (+ x 1))) :ruleset r)\n\
                     (unstable-combined-ruleset both r)\n";
        for schedule in [
            "(let-scheduler s (back-off)) (repeat 3 (run-with s r))",
            "(repeat 3 (run r) (eval 1))",
            "(repeat 3 (run r)) (print-size n)",
            "(repeat 3 (run both) (eval 1))",
        ] {
            let (wrote, result) = ran("", &format!("{rules}(run-schedule {schedule})\n(print-size n)"));
            assert_eq!(result["report"], Json::Null, "{schedule}");
            assert_eq!(wrote.last().unwrap(), "out: 4\n", "{schedule}");
        }
    }

    #[test]
    fn an_error_of_running_code_has_a_place() {
        let overflow = "(let $x 1)\n(extract (+ 9223372036854775807 $x))";
        assert!(error(overflow).starts_with("1:9 "), "{}", error(overflow));
        let merge = "(function f () i64 :no-merge)\n(set (f) 1)\n(set (f) 2)";
        assert!(error(merge).starts_with("2:0 "), "{}", error(merge));
    }

    #[test]
    fn lines_count_from_the_readers_first() {
        let text = "(relation r (i64))\n(r 1)\n(check (r 1))\n(check (r 2))";
        let result = run("", text, 2, |_, _| {});
        let report = result["report"].as_str().unwrap();
        assert!(report.starts_with("In 2:1-13 of main.egg: (check (r 2))"), "{report}");
        assert_eq!(result["diagnostics"][0]["range"]["start"]["line"], 3);

        let result = run("", "(check (= 1 2))\n(check (= 1 1))", 1, |_, _| {});
        let report = result["report"].as_str().unwrap();
        assert!(report.starts_with("In 1:1-15 of setup.egg: (check (= 1 2))"), "{report}");
        assert_eq!(result["diagnostics"], json!([]));
    }

    #[test]
    fn a_program_that_does_not_parse_does_not_start() {
        let (wrote, result) = ran("", "(print-size)\n(extract");
        assert!(wrote.is_empty());
        assert_eq!(result["diagnostics"][0]["message"], "parse error: unexpected end of file");
    }
}
