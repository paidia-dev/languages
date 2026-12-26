//! What the editor shows of a document: egglog's own errors and warnings, and the names it
//! declares.
//!
//! The document is checked form by form, so that a mistake in a rule leaves the errors of the later
//! ones visible: a declaration runs, which evaluates nothing, and the rest is type-checked and
//! never run (`resolve_program`). After a declaration that fails the check ends: every use of its
//! names would be an error of its own.
//!
//! What only a run finds: a variable of a rule that nothing grounds, which egglog looks for when it
//! adds the rule, and what is wrong in a schedule of the extensions (`language::running`), but for
//! the names of its rulesets.

use egglog::EGraph;
use serde_json::{Value as Json, json};

use crate::syntax::{self, Declaration, Rulesets};
use crate::{FILE, language, place, warnings};

pub fn analyse(text: &str) -> Json {
    warnings::hold();
    let forms = syntax::read(text);
    let mut egraph = language::checking();
    let mut diagnostics = Vec::new();
    let mut names = Vec::new();
    let mut rulesets = Rulesets::default();
    // The names that are known by their type only.
    let mut typed: Vec<&str> = Vec::new();

    let mut checking = true;
    // The text up to the form, blank: each form is checked by itself, at its place. A space for
    // each character, since that is what egglog counts.
    let mut blank = String::with_capacity(text.len());
    let mut blanked = 0;
    for form in &forms {
        let mut declared = Vec::new();
        syntax::declarations(text, form, &mut declared);
        blank.extend(text[blanked..form.start].chars().map(|c| if c == '\n' { c } else { ' ' }));
        blanked = form.start;
        if checking {
            let source = format!("{blank}{}", form.text(text));
            let runs = match form.head(text) {
                "sort" | "datatype" | "datatype*" | "constructor" | "relation" | "primitive" => true,
                "function" => !form.mentions(text, &typed),
                _ => false,
            };
            if !runs {
                typed.extend(declared.iter().map(|d| d.name.text(text)));
            }
            let checked = check(&mut egraph, runs, &source);
            for warning in warnings::take() {
                let (at, message) = place::of_message(&warning, text, &forms);
                diagnostics.push(place::diagnostic(text, at, 2, &message));
            }
            if let Err(error) = checked {
                let (at, message) = place::of_message(&error, text, &forms);
                let at = at.unwrap_or((form.start, form.end));
                diagnostics.push(place::diagnostic(text, Some(at), 1, &message));
                checking = declared.is_empty() && !matches!(form.head(text), "push" | "pop");
            } else if let Some(name) = rulesets.unknown(text, form) {
                let message = format!("No such ruleset: {}", name.text(text));
                diagnostics.push(place::diagnostic(text, Some((name.start, name.end)), 1, &message));
            }
            rulesets.declare(text, form);
        }
        names.extend(declared.into_iter().map(|d| name(text, &mut egraph, &d)));
    }
    json!({ "diagnostics": diagnostics, "names": names })
}

/// Checks one form. A declaration `runs`: `primitive`, a command of the extensions, is run-time code
/// to egglog, which would check nothing of it otherwise, and its `unstable-fn` looks for a function
/// that is there. A function whose `:merge` uses a name that is only typed, a global above all,
/// would panic: it is typed too, and a primitive that names it is an error only here.
fn check(egraph: &mut EGraph, runs: bool, source: &str) -> Result<(), String> {
    let file = Some(FILE.to_string());
    let checked = if runs {
        egraph.parse_and_run_program(file, source).map(|_| ())
    } else {
        egraph.resolve_program(file, source).map(|_| ())
    };
    checked.map_err(|error| error.to_string())
}

/// A declared name: its kind, its type where egglog gives it one, its declaration and place.
fn name(text: &str, egraph: &mut EGraph, declaration: &Declaration) -> Json {
    let Declaration { name, kind, form } = declaration;
    let own = name.text(text);
    let types = egraph.type_info();
    let signature = match *kind {
        "constructor" | "function" => types.get_func_type(own).map(|f| {
            let inputs: Vec<_> = f.input.iter().map(|sort| sort.name()).collect();
            format!("({own} {}) -> {}", inputs.join(" "), f.output.name()).replace(" )", ")")
        }),
        "global" => types.get_global_sort(own).map(|sort| format!("{own} : {}", sort.name())),
        _ => None,
    };

    json!({
        "name": own,
        "kind": kind,
        "signature": signature,
        "form": form.text(text),
        "range": place::range(text, name.start, name.end),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn messages(text: &str) -> Vec<String> {
        let analysis = analyse(text);
        let all = analysis["diagnostics"].as_array().unwrap().iter();
        all.map(|d| {
            let start = &d["range"]["start"];
            format!(
                "{} {}:{} {}",
                d["severity"], start["line"], start["character"], d["message"].as_str().unwrap(),
            )
        })
        .collect()
    }

    #[test]
    fn shows_the_error_of_each_rule_and_runs_nothing() {
        assert_eq!(
            messages(
                "(datatype Math (Num i64))\n(rewrite (Nun x) (Num x))\n(extract (Num \"é\"))\n\
                 (check (= (Num 1) (Num 2)))\n(let e (Num 1))",
            ),
            [
                "1 1:9 Unbound function Nun",
                "1 2:14 Expect expression \"é\" to have type i64, but get type String",
                "2 4:0 Global `e` should start with `$`. Enable `--strict-mode` to turn this \
                 warning into an error. Suppressing additional warnings of this type.",
            ],
        );
    }

    #[test]
    fn marks_the_same_behind_any_letter() {
        for letter in ["e", "é", "😀"] {
            let text = format!("(datatype M (S String))\n(let $a (S \"{letter}\")) (let $b (S zzz))");
            let found = &analyse(&text)["diagnostics"][0];
            let start = 27 + letter.encode_utf16().count();
            assert_eq!(found["range"]["start"]["character"], start, "{letter}");
            assert_eq!(found["range"]["end"]["character"], start + 3, "{letter}");
            assert_eq!(found["message"], "Unbound symbol zzz", "{letter}");
        }
    }

    #[test]
    fn checks_schedules_extractions_and_rulesets() {
        assert_eq!(
            messages(
                "(datatype N (Num i64))\n(ruleset r)\n(rule ((Num x)) ((Num 1)) :ruleset q)\n\
                 (run r 5)\n(run q 5)\n(run-schedule (repeat 3 r q (run :until (= (Num 1) 2))))\n\
                 (run-schedule (saturate (run-with s q) (print-size)))\n(multi-extract 2 (Num 1) (Nun 2))",
            ),
            [
                "1 2:35 No such ruleset: q",
                "1 4:5 No such ruleset: q",
                "1 5:43 Expect expression @Num2 to have type N, but get type i64",
                "1 6:36 No such ruleset: q",
                "1 7:25 Unbound function Nun",
            ],
        );
    }

    #[test]
    fn a_declaration_that_fails_is_the_last_error() {
        assert_eq!(
            messages("(datatype Math (Num i46))\n(Num 1)"),
            ["1 0:15 Undefined sort i46"],
        );
    }

    #[test]
    fn an_open_form_leaves_the_names_before_it() {
        let analysis = analyse("(relation edge (i64 i64))\n(primitive twice (i64) i64 (* _0 2))\n(rule ((edge");
        assert_eq!(analysis["diagnostics"][0]["message"], "parse error: unexpected end of file");
        assert_eq!(analysis["names"][0]["name"], "edge");
        assert_eq!(analysis["names"][1]["kind"], "primitive");
        assert_eq!(analyse("(datatype M (Add M M))")["names"][1]["signature"], "(Add M M) -> M");
    }

    #[test]
    fn a_primitive_can_take_a_function_by_name() {
        let text = "(sort IntToInt (UnstableFn (i64) i64))\n\
                    (function f (i64) i64 :merge (max old new))\n\
                    (primitive apply-f (i64) i64 (unstable-app (unstable-fn \"f\") _0))\n\
                    (let $x 1)\n(function g () i64 :merge (max old $x))\n\
                    (function h () i64 :merge (min old (g)))\n\
                    (check (= (apply-f 1) (h)))\n(check (g 1))";
        assert_eq!(messages(text), ["1 7:7 Arity mismatch, expected 0 args: (g 1)"]);
    }

    #[test]
    fn a_defined_primitive_can_be_used() {
        let text = "(primitive twice (i64) i64 (* _0 2))\n(check (= (twice 2) 4))";
        assert_eq!(messages(text), [""; 0]);
    }
}
