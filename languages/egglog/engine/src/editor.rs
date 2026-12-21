//! What the editor shows of a document: egglog's own errors and warnings, and the names it
//! declares.
//!
//! The document is type-checked command by command and never run (`resolve_program`), so that a
//! mistake in a rule leaves the errors of the later ones visible. After a declaration that fails
//! the check ends: every use of its names would be an error of its own.

use egglog::EGraph;
use egglog_experimental::new_experimental_egraph;
use serde_json::{Value as Json, json};

use crate::syntax::{self, Declaration};
use crate::{FILE, place, warnings};

pub fn analyse(text: &str) -> Json {
    warnings::hold();
    let forms = syntax::read(text);
    let mut egraph = new_experimental_egraph();
    let mut diagnostics = Vec::new();
    let mut names = Vec::new();

    let mut checking = true;
    // The text up to the form, blank: each form is checked by itself, at its place.
    let mut blank = String::with_capacity(text.len());
    for form in &forms {
        let mut declared = Vec::new();
        syntax::declarations(text, form, &mut declared);
        blank.extend(text[blank.len()..form.start].bytes().map(|b| match b {
            b'\n' => '\n',
            _ => ' ',
        }));
        if checking {
            let source = format!("{blank}{}", form.text(text));
            let checked = check(&mut egraph, form.head(text), &source);
            for warning in warnings::take() {
                let (at, message) = place::of_message(&warning, text, &forms);
                diagnostics.push(place::diagnostic(text, at, 2, &message));
            }
            if let Err(error) = checked {
                let (at, message) = place::of_message(&error, text, &forms);
                let at = at.unwrap_or((form.start, form.end));
                diagnostics.push(place::diagnostic(text, Some(at), 1, &message));
                checking = declared.is_empty() && !matches!(form.head(text), "push" | "pop");
            }
        }
        names.extend(declared.into_iter().map(|d| name(text, &mut egraph, &d)));
    }
    json!({ "diagnostics": diagnostics, "names": names })
}

/// Type-checks one form. Two commands of the extensions are run-time code to egglog, which would
/// check nothing of them:
/// - `primitive` runs, which defines the name and evaluates nothing;
/// - `extract` is checked as egglog's own command of that name, which takes the same arguments.
fn check(egraph: &mut EGraph, head: &str, source: &str) -> Result<(), String> {
    let file = Some(FILE.to_string());
    let checked = match head {
        "primitive" => egraph.parse_and_run_program(file, source).map(|_| ()),
        "extract" => {
            let extended = std::mem::take(&mut egraph.parser);
            let checked = egraph.resolve_program(file, source).map(|_| ());
            egraph.parser = extended;
            checked
        }
        _ => egraph.resolve_program(file, source).map(|_| ()),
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
    fn a_defined_primitive_can_be_used() {
        let text = "(primitive twice (i64) i64 (* _0 2))\n(check (= (twice 2) 4))";
        assert_eq!(messages(text), [""; 0]);
    }
}
