/**
 * Reads a program one top-level declaration at a time through SOSML, as a
 * toplevel reads a file: each declaration is parsed, type-checked and (when
 * asked) evaluated in the state the previous one left. Both workers use it:
 * the language server for diagnostics, hover and completion (elaboration
 * only, nothing runs), the run worker for the program's output.
 *
 * SOSML's tokens and errors carry no positions, so this finds them:
 *  - declarations: a SOSML parser reads the whole token list once, and the
 *    token index before and after each declaration, matched to lex.ts's
 *    tokens (which have offsets), gives its range;
 *  - a syntax error is at the token the parser stopped on;
 *  - a type error is at the identifier its message names, if it names one
 *    that the declaration contains, else at the declaration's first line.
 *
 * The first error stops the reading: what follows would only report what the
 * failed declaration left unbound. The declarations before it still count.
 */
import { type Lexed, lex, type Token } from "./lex.ts";
import { bindingsSince } from "./print.ts";
import type { Interpreter, Options, State } from "./sosml.ts";

/** SOSML's own defaults for `interpret`, with Basis vectors. */
const OPTIONS: Options = {
  allowSuccessorML: false,
  disableElaboration: false,
  allowVector: true,
  strictMode: true,
  realEquality: false,
};

export interface Span {
  start: number;
  end: number;
}

export interface Note extends Span {
  message: string;
}

/** One top-level declaration that was read. */
export interface Step extends Span {
  before: State;
  after: State;
  /** What the program printed while it ran. */
  stdout: string;
  warnings: Note[];
  /** What it bound, printed with values when evaluated. */
  bindings: string[];
}

export interface Failure extends Span {
  kind: "syntax" | "type" | "exception";
  message: string;
}

export interface Analysis {
  steps: Step[];
  failure?: Failure;
  /** The state after the last declaration that was read without a failure. */
  state: State;
  tokens: Token[];
}

export interface Request {
  /** Evaluate each declaration, not only check it. */
  evaluate: boolean;
  /** Called with each declaration as it is done. */
  onStep?(step: Step): void;
}

/** The first line of a range: where an error with no position of its own is marked. */
function firstLine(text: string, span: Span): Span {
  const newline = text.indexOf("\n", span.start);
  return { start: span.start, end: newline < 0 || newline > span.end ? span.end : newline };
}

/** Messages that name the identifier at fault in quotes. */
const NAMES_THE_CULPRIT = /^(Unbound|Undefined|Duplicate|Unknown|Identifier)/i;

/** Where in the tokens `from..to` the error `message` belongs. */
function locate(text: string, message: string, tokens: Token[], from: number, to: number): Span {
  const declaration = tokens.slice(from, to);
  const first = declaration[0];
  const last = declaration.at(-1);
  if (!first || !last) return { start: 0, end: 0 };
  if (NAMES_THE_CULPRIT.test(message)) {
    for (const match of message.matchAll(/"([^"]+)"/g)) {
      const token = declaration.find((t) => t.text === match[1]);
      if (token) return { start: token.start, end: token.end };
    }
  }
  return firstLine(text, { start: first.start, end: last.end });
}

let base: State | undefined;
let baseFor: Interpreter | undefined;

/** The state with the Basis library loaded, made once. */
function initialState(I: Interpreter): State {
  if (!base || baseFor !== I) {
    base = I.getFirstState(undefined, OPTIONS);
    baseFor = I;
  }
  return base;
}

/** The message of an error SOSML threw (its `name` says the phase, which the diagnostic's source does). */
function messageOf(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).trim();
  return /starving/.test(text)
    ? "The declaration is incomplete: more input is expected."
    : text.replaceAll(" → ", " -> ");
}

/** The token ranges of the top-level declarations in `tokens`, and where parsing failed, if it did. */
function declarations(
  I: Interpreter,
  sosmlTokens: { text: string }[],
  state: State,
): { ranges: [number, number][]; failure?: { index: number; message: string } } {
  const parseState = state.getNestedState();
  const parser = new I.Parser.Parser(sosmlTokens, parseState, parseState.id, OPTIONS);
  const ranges: [number, number][] = [];
  try {
    while (parser.position < sosmlTokens.length) {
      const start = parser.position;
      const declaration = parser.parseSimpleDeclaration(true, true);
      if (declaration instanceof I.Declarations.EmptyDeclaration) {
        const next = sosmlTokens[parser.position]?.text;
        if (
          parser.position >= sosmlTokens.length ||
          next === "in" ||
          next === "end" ||
          next === ")" ||
          parser.position === start
        )
          break;
        continue;
      }
      ranges.push([start, parser.position]);
      if (sosmlTokens[parser.position]?.text === ";") parser.position++;
    }
    const stray = sosmlTokens[parser.position];
    if (stray)
      return {
        ranges,
        failure: { index: parser.position, message: `Junk after declaration: "${stray.text}".` },
      };
  } catch (error) {
    return {
      ranges,
      failure: { index: parser.position, message: messageOf(error) },
    };
  }
  return { ranges };
}

/**
 * Reads `text`. Never throws for a program's own errors: they are the
 * analysis's `failure`.
 */
export function analyse(I: Interpreter, text: string, request: Request): Analysis {
  const initial = initialState(I);
  const lexed: Lexed = lex(text);
  const { tokens } = lexed;
  const analysis: Analysis = { steps: [], state: initial, tokens };

  let sosmlTokens: { text: string }[];
  // SOSML's lexer sees only what this lexer found: a lexical error ends the program there.
  const sosmlLex = (end: number) => I.Lexer.lex(`${text.slice(0, end)}\n;`, OPTIONS);
  try {
    sosmlTokens = sosmlLex(lexed.error?.start ?? text.length);
  } catch (error) {
    // SOSML rejects something this lexer accepts (an invalid escape, say) and
    // names no place: it is the first token whose end makes the prefix fail.
    let low = 0;
    let high = tokens.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      try {
        sosmlLex(tokens[mid]?.end ?? 0);
        low = mid + 1;
      } catch {
        high = mid;
      }
    }
    const culprit = tokens[low];
    analysis.failure = {
      kind: "syntax",
      message: messageOf(error),
      start: culprit?.start ?? 0,
      end: culprit?.end ?? 0,
    };
    return analysis;
  }
  // The last token is the `;` that ends the program: a declaration that
  // ends it (`struct … end`) is not complete to the parser without one.
  const aligned =
    sosmlTokens.length === tokens.length + 1 &&
    tokens.every((t, i) => sosmlTokens[i]?.text === t.text);

  const parsed = aligned
    ? declarations(I, sosmlTokens, initial)
    : // The lexers disagree: read the whole program as one declaration.
      { ranges: [[0, tokens.length]] as [number, number][] };

  let state = initial;
  const options: Options = request.evaluate ? OPTIONS : { ...OPTIONS, disableEvaluation: true };
  for (const [from, to] of parsed.ranges) {
    const first = tokens[from];
    const last = tokens[to - 1];
    if (!first || !last) continue;
    const span = { start: first.start, end: last.end };
    try {
      const result = I.interpret(`${text.slice(span.start, span.end)};`, state, options);
      const stdout = result.warnings
        .filter((w) => w.type === -2)
        .map((w) => w.message)
        .join("");
      if (result.evaluationErrored) {
        // Whatever the declaration printed before it failed still counts.
        const error = result.error?.toString(result.state) ?? "unknown";
        analysis.steps.push({
          ...span,
          before: state,
          after: state,
          stdout,
          warnings: [],
          bindings: [],
        });
        const failed = analysis.steps.at(-1);
        if (failed) request.onStep?.(failed);
        analysis.failure = { kind: "exception", message: `uncaught exception ${error}`, ...span };
        return analysis;
      }
      const step: Step = {
        ...span,
        before: state,
        after: result.state,
        stdout,
        warnings: result.warnings
          .filter((w) => w.type !== -2)
          .map((w) => ({ message: w.message.trim(), ...firstLine(text, span) })),
        bindings: bindingsSince(result.state, state.id + 1, request.evaluate),
      };
      analysis.steps.push(step);
      analysis.state = result.state;
      state = result.state;
      request.onStep?.(step);
    } catch (error) {
      if (error instanceof RangeError) {
        // The engine's own stack ran out, as a deep non-tail recursion can make it.
        analysis.failure = {
          kind: "exception",
          message: "uncaught exception: stack overflow",
          ...span,
        };
        return analysis;
      }
      const message = messageOf(error);
      analysis.failure = {
        kind: "type",
        message,
        ...(aligned ? locate(text, message, tokens, from, to) : firstLine(text, span)),
      };
      return analysis;
    }
  }

  const failure = parsed.failure;
  // A parser that ran off the end of tokens cut short by a lexical error only
  // reports the lexical error.
  if (lexed.error && (!failure || failure.index >= tokens.length)) {
    analysis.failure = { kind: "syntax", ...lexed.error };
  } else if (failure) {
    // Running off the end of the program is reported at its last token.
    const token = tokens[failure.index] ?? tokens.at(-1);
    const end = tokens.at(-1)?.end ?? 0;
    analysis.failure = {
      kind: "syntax",
      message:
        failure.index >= tokens.length
          ? `Unexpected end of the program (${failure.message.replace(/\.$/, "")}).`
          : failure.message,
      start: token?.start ?? end,
      end: token?.end ?? end,
    };
  }
  return analysis;
}
