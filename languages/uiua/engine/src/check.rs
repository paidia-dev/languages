//! A page's tests of a program: each line of them that asserts something (`⍤`), in a test block or
//! not, is one test, as `uiua test` takes it. The program runs first, as `run` runs it, and the
//! tests see its names and what it left on the stack. One test that fails does not stop the others.

use std::{mem::take, sync::Arc};

use serde_json::{Value as Json, json};
use uiua::{
    AsciiToken, Compiler, ImplPrimitive, Inputs, Node, PreEvalMode, Primitive, RunMode, Span, SysBackend,
    Token, Uiua, UiuaError, UiuaErrorKind, UiuaResult, Value, lex,
};

use crate::{
    backend::Backend,
    place::{self, Split, TESTS},
    run::{compile, runtime},
};

/// Runs `tests` after `hidden` and `text`. `tell` gets what becomes of each test, as the lines that
/// `Report` in languages/checks.ts reads. The answer has `ok`, whether the tests ran; `tests`, why
/// they did not, where that is their own mistake; `report`, why the program did not come to them;
/// and `diagnostics`, the errors at places of `text`.
pub fn check(hidden: &str, text: &str, tests: &str, tell: impl Fn(&str)) -> Json {
    let shared: Arc<dyn SysBackend> = Arc::new(Backend::new("", |_, _| {}));
    let mut compiler = Compiler::with_backend(shared.clone());
    let mut runtime = runtime(shared, vec![]);
    let split = Split::new(hidden, text);
    let mut diagnostics = Vec::new();

    compiler.mode(RunMode::Normal);
    let program = compile(&mut compiler, split.first())
        .and_then(|setup| Ok((setup, compile(&mut compiler, &split.second())?)));
    let program = match program {
        Ok(program) => program,
        Err(error) => return stopped(text, &split.error(error)),
    };
    // The tests run when they are run, not while they compile, so that the limit is that of one.
    compiler.mode(RunMode::All);
    compiler.pre_eval_mode(PreEvalMode::Lazy);
    let root = match compile(&mut compiler, tests) {
        Ok(root) => root,
        Err(error) => {
            let error = split.error(error);
            return json!({ "ok": false, "tests": place::told(&error), "diagnostics": [] });
        }
    };
    let spans: Vec<Span> = compiler.assembly().spans.iter().cloned().collect();
    let mut lines = Lines::new(tests, &spans);
    let ran = runtime
        .run_asm(compiler.finish())
        .and_then(|()| runtime.exec(program.0))
        .and_then(|()| runtime.exec(program.1));
    if let Err(error) = ran {
        return stopped(text, &split.error(error));
    }

    // `asserts`: the test's assertion, if it compares, `⍤⤙≍ expected got`.
    let mut failed = |error: UiuaError, asserts: Option<&Span>| {
        let compared = matches!(&*error.kind, UiuaErrorKind::Throw(_, at, _) if Some(at) == asserts);
        let error = split.error(error);
        for found in place::error_diagnostics(text, &error) {
            if !diagnostics.contains(&found) {
                diagnostics.push(found);
            }
        }
        match &*error.kind {
            // Of a comparison what came is beside the assertion; of any other a text says why.
            UiuaErrorKind::Throw(value, ..) if compared || !matches!(**value, Value::Char(_)) => {
                event(&tell, "got", &shown(value));
                tell("failed\n");
            }
            _ => event(&tell, "failed", &place::message(&error)),
        }
    };
    let mut nodes: Vec<Node> = Vec::new();
    for mut node in root {
        let asserts = assertion(&mut node);
        nodes.push(node);
        if let Some(at) = asserts {
            let (name, compares) = lines.next(at);
            event(&tell, "begin", &name);
            match all(&mut runtime, take(&mut nodes)) {
                Ok(()) => tell("ok\n"),
                Err(error) => failed(error, spans.get(at).filter(|_| compares)),
            }
        }
    }
    // Lines below the last test that assert nothing.
    if let Err(error) = all(&mut runtime, nodes) {
        event(&tell, "begin", TESTS);
        failed(error, None);
    }
    tell("end\n");
    json!({ "ok": true, "diagnostics": diagnostics })
}

fn stopped(text: &str, error: &UiuaError) -> Json {
    let report = error.report().color(false).to_string();
    let diagnostics = place::error_diagnostics(text, error);
    json!({ "ok": false, "report": report, "diagnostics": diagnostics })
}

/// A value as Uiua draws it, an array of several lines below the words before it.
fn shown(value: &Value) -> String {
    let text = value.show();
    let lines: Vec<&str> = text.lines().map(str::trim_end).collect();
    match lines.len() {
        0 | 1 => lines.concat(),
        _ => format!("\n{}", lines.join("\n")),
    }
}

fn event(tell: &impl Fn(&str), name: &str, text: &str) {
    let text = text.replace('\\', "\\\\").replace('\n', "\\n");
    tell(&format!("{name} {text}\n"));
}

/// Runs a test. One that fails leaves the stack as high as it was.
fn all(runtime: &mut Uiua, nodes: Vec<Node>) -> UiuaResult {
    let height = runtime.stack().len();
    let ran = nodes.into_iter().try_for_each(|node| runtime.exec(node));
    if ran.is_err() {
        let (mut stack, _) = runtime.take_stacks();
        stack.truncate(height);
        stack.into_iter().for_each(|value| runtime.push(value));
    }
    ran
}

/// Where `node` ends in a test's assertion, which Uiua would count and go on: made one that ends
/// the test, and its span.
fn assertion(node: &mut Node) -> Option<usize> {
    match node {
        Node::ImplPrim(ImplPrimitive::TestAssert, span) => {
            let span = *span;
            *node = Node::Prim(Primitive::Assert, span);
            Some(span)
        }
        Node::Run(nodes) => nodes.make_mut().last_mut().and_then(assertion),
        Node::NoInline(inner) => assertion(Arc::make_mut(inner)),
        Node::TrackCaller(inner) => assertion(&mut Arc::make_mut(inner).node),
        _ => None,
    }
}

/// The lines of the tests.
struct Lines<'a> {
    text: Vec<&'a str>,
    /// Each line's comment, or an empty text.
    comments: Vec<&'a str>,
    /// How many brackets each line leaves open, less those that it closes of the lines above.
    open: Vec<i32>,
    /// The line of each span of the program that is in the tests, counted from 0.
    of: Vec<Option<usize>>,
    /// The first line below the last test.
    below: usize,
}

impl<'a> Lines<'a> {
    fn new(tests: &'a str, spans: &[Span]) -> Self {
        let text: Vec<&str> = tests.lines().collect();
        let mut comments = vec![""; text.len()];
        let mut open = vec![0; text.len()];
        for token in lex(tests, (), &mut Inputs::default()).0 {
            let (start, end) = (token.span.start, token.span.end);
            let line = start.line as usize - 1;
            match token.value {
                Token::Comment => {
                    let comment = &tests[start.byte_pos as usize..end.byte_pos as usize];
                    comments[line] = comment.trim_start_matches('#').trim();
                }
                Token::Simple(AsciiToken::OpenParen | AsciiToken::OpenBracket | AsciiToken::OpenCurly) => {
                    open[line] += 1;
                }
                Token::Simple(AsciiToken::CloseParen | AsciiToken::CloseBracket | AsciiToken::CloseCurly) => {
                    open[line] -= 1;
                }
                _ => {}
            }
        }
        let of = spans.iter().map(place::line_of_tests).collect();
        Self {
            text,
            comments,
            open,
            of,
            below: 0,
        }
    }

    /// What the next test is called, its comment or its text, and whether it compares two values.
    /// `at` is its assertion. One in a function of the tests says nothing of the line that calls it:
    /// that is then the next one that is no definition. A test goes on below while a bracket is open.
    fn next(&mut self, at: usize) -> (String, bool) {
        let runs = |line: &str| !line.is_empty() && !line.starts_with(['#', '┌', '└']) && !line.contains('←');
        let own = self.of.get(at).copied().flatten();
        let line = own
            .filter(|&line| line >= self.below && self.text.get(line).is_some_and(|text| !text.contains('←')))
            .or_else(|| (self.below..self.text.len()).find(|&line| runs(self.text[line].trim())));
        let Some(line) = line else {
            return (TESTS.into(), false);
        };
        let mut text = self.text[line].trim().to_string();
        self.below = line + 1;
        while self.below < self.text.len() && self.open[line..self.below].iter().sum::<i32>() > 0 {
            text = format!("{text} {}", self.text[self.below].trim());
            self.below += 1;
        }
        let compares = text.starts_with("⍤⤙≍");
        let comments = &self.comments[line..self.below];
        let name = match comments.iter().find(|comment| !comment.is_empty()) {
            Some(comment) => comment.to_string(),
            None => text,
        };
        (name, compares)
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::*;

    fn checked(hidden: &str, text: &str, tests: &str) -> (String, Json) {
        let told = RefCell::new(String::new());
        let answer = check(hidden, text, tests, |line| told.borrow_mut().push_str(line));
        (told.into_inner(), answer)
    }

    #[test]
    fn each_line_that_asserts_is_a_test() {
        let (told, answer) = checked(
            "Two ← 2\n",
            "Double ← ×Two\n",
            "Same ← ⍤⤙≍\n┌─╴test\n  ⍤⤙≍ 8 Double 4 # doubles\n  X ← Double 5\n  ⍤⤙≍ 11 X\n  Same 6 Double 3\n\n  Same 5 Double 3\n└─╴\n⍤\"no # no\" =1 2\n",
        );
        assert_eq!(
            told,
            "begin doubles\nok\nbegin ⍤⤙≍ 11 X\ngot 10\nfailed\nbegin Same 6 Double 3\nok\nbegin Same 5 Double 3\ngot 6\nfailed\n\
             begin ⍤\"no # no\" =1 2\nfailed no # no\nend\n"
        );
        assert_eq!(answer, json!({ "ok": true, "diagnostics": [] }));
    }

    #[test]
    fn a_test_of_several_lines_has_its_whole_text_or_its_comment() {
        let (told, _) = checked(
            "",
            "F ← +1\n",
            "⍤⤙≍ [2\n     3] F [1 2]\n⍤⤙≍ (\n  2\n) F 1 # below\n⍤⤙≍ 2 F 1\n",
        );
        assert_eq!(told, "begin ⍤⤙≍ [2 3] F [1 2]\nok\nbegin below\nok\nbegin ⍤⤙≍ 2 F 1\nok\nend\n");
    }

    #[test]
    fn an_error_is_one_tests_and_has_its_place_in_the_program() {
        let (told, answer) = checked(
            "F ← +1\n",
            "G ← +1_2\n5\n",
            "⍤⤙≍ 6 F\n⍤⤙≍ 1 G 1_2_3\n⍤⤙≍ 1 G 1_2_3_4\n⍤⤙≍ 7_7 G 6_5\n",
        );
        assert!(told.starts_with("begin ⍤⤙≍ 6 F\nok\nbegin ⍤⤙≍ 1 G 1_2_3\nfailed "), "{told}");
        assert!(told.ends_with("\nbegin ⍤⤙≍ 7_7 G 6_5\nok\nend\n"), "{told}");
        let places = answer["diagnostics"].as_array().unwrap();
        assert_eq!(places[0]["range"]["start"], json!({ "line": 0, "character": 4 }));
    }
}
