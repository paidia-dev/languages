//! egglog with its project's extensions, as the workers use it. Two parse-time macros give the
//! extensions' `run-schedule`, and in the editor their extractions, to egglog's own commands of
//! the same meaning: egglog type-checks those, and an extension's command is only run-time code.

use std::sync::Arc;

use egglog::EGraph;
use egglog::ast::{Command, Expr, ParseError, Parser, Schedule, Sexp, SimpleMacro, Span};
use egglog_experimental::new_experimental_egraph;

/// The e-graph a program runs in.
pub fn running() -> EGraph {
    let mut egraph = new_experimental_egraph();
    egraph.parser.add_command_macro(Arc::new(SimpleMacro::new("run-schedule", run_schedule)));
    egraph
}

/// The e-graph the editor type-checks in.
pub fn checking() -> EGraph {
    let mut egraph = running();
    let extract = |args: &[Sexp], span, parser: &mut Parser| match args {
        [term] => Ok(vec![extraction(term, None, span, parser)?]),
        [term, count] => Ok(vec![extraction(term, Some(count), span, parser)?]),
        _ => Err(ParseError(span, "usage: (extract <expr> <number of variants>?)".to_string())),
    };
    let multi_extract = |args: &[Sexp], span: Span, parser: &mut Parser| match args {
        [count, terms @ ..] if !terms.is_empty() => (terms.iter())
            .map(|term| extraction(term, Some(count), span.clone(), parser))
            .collect(),
        _ => Err(ParseError(span, "usage: (multi-extract <number of variants> <expr>+)".to_string())),
    };
    egraph.parser.add_command_macro(Arc::new(SimpleMacro::new("extract", extract)));
    egraph.parser.add_command_macro(Arc::new(SimpleMacro::new("multi-extract", multi_extract)));
    egraph
}

fn extraction(
    term: &Sexp,
    count: Option<&Sexp>,
    span: Span,
    parser: &mut Parser,
) -> Result<Command, ParseError> {
    let count = match count {
        Some(count) => parser.parse_expr(count)?,
        None => Expr::Lit(span.clone(), 0.into()),
    };
    Ok(Command::Extract(span, parser.parse_expr(term)?, count))
}

/// A schedule in egglog's own words is egglog's own command. The extension's takes the rest: a
/// scheduler, `eval`, and commands between the steps.
fn run_schedule(args: &[Sexp], span: Span, parser: &mut Parser) -> Result<Vec<Command>, ParseError> {
    if !args.iter().all(own) {
        let args = args.iter().map(|arg| parser.parse_expr(arg)).collect::<Result<_, _>>()?;
        return Ok(vec![Command::UserDefined(span, "run-schedule".to_string(), args)]);
    }
    let steps = args.iter().map(|arg| parser.parse_schedule(arg)).collect::<Result<_, _>>()?;
    Ok(vec![Command::RunSchedule(Schedule::Sequence(span, steps))])
}

/// Whether egglog has the step itself.
fn own(step: &Sexp) -> bool {
    let Sexp::List(items, _) = step else {
        return true;
    };
    match items.as_slice() {
        [Sexp::Atom(head, _), steps @ ..] => match head.as_str() {
            "run" => true,
            "seq" | "saturate" | "repeat" => steps.iter().all(own),
            _ => false,
        },
        _ => false,
    }
}
