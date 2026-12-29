/**
 * The values of `${{ }}` expressions that are known before a run. GitHub's own evaluator computes them, in
 * contexts that hold only what the workflow and the moment say; what is missing there, only a run knows.
 */
import { data, Evaluator, Lexer, Parser } from "@actions/expressions";
import { type Expr, IndexAccess, Literal } from "@actions/expressions/ast";
import { isBasicExpression, isMapping, isString } from "@actions/workflow-parser";
import { splitAllowedContext } from "@actions/workflow-parser/templates/allowed-context";
import type { TemplateToken } from "@actions/workflow-parser/templates/tokens/template-token";

/** What only a run knows. The message names it: `secrets.TOKEN`. */
export class Unknown extends Error {}

/** `github`, `inputs` and the like, each with the values that are known. */
export type Contexts = Record<string, Record<string, unknown>>;
type Value = data.ExpressionData;

/** Whether all that came before has succeeded. Nothing fails here, but a job that was skipped is no success. */
export type Status = () => boolean;

/** `needs.build.outputs.version`, as far as the names are written out. */
const path = (expr: Expr): string =>
  expr instanceof IndexAccess
    ? `${path(expr.expr)}.${expr.index instanceof Literal ? expr.index.literal.coerceString() : "*"}`
    : ((expr as { name?: { lexeme: string } }).name?.lexeme ?? "a value");

class Known extends Evaluator {
  override visitContextAccess(access: Parameters<Evaluator["visitContextAccess"]>[0]): Value {
    return super.visitContextAccess(access) ?? this.#unknown(access);
  }
  override visitIndexAccess(access: Parameters<Evaluator["visitIndexAccess"]>[0]): Value {
    try {
      const value = super.visitIndexAccess(access);
      return value.kind === data.Kind.Null ? this.#unknown(access) : value;
    } catch (error) {
      if (error instanceof Unknown) this.#unknown(access);
      throw error;
    }
  }
  #unknown(access: Expr): never {
    throw new Unknown(path(access));
  }
}

/** The value of an expression that stands at `token`. It throws `Unknown` where only a run knows it. */
export function evaluate(
  expression: string,
  token: TemplateToken,
  contexts: Contexts,
  success: Status,
): Value {
  // A job without an `if` has GitHub's own, which comes from no place in the text.
  const { namedContexts, functions } = splitAllowedContext(
    token.definitionInfo?.allowedContext ?? ["success(0,0)"],
  );
  const answers: Record<string, Status> = {
    success,
    failure: () => false,
    cancelled: () => false,
    always: () => true,
  };
  const calls = functions.map((known) => ({
    ...known,
    call: () => {
      const answer = answers[known.name.toLowerCase()];
      if (!answer) throw new Unknown(`${known.name}()`);
      return new data.BooleanData(answer());
    },
  }));
  const parsed = new Parser(new Lexer(expression).lex().tokens, namedContexts, calls).parse();
  const values = JSON.parse(JSON.stringify(contexts), data.reviver) as data.Dictionary;
  return new Known(parsed, values, new Map(calls.map((f) => [f.name.toLowerCase(), f]))).evaluate();
}

/** A value as a reader sees it: a list or an object as JSON. */
export const shown = (value: Value): string =>
  value.primitive ? value.coerceString() : JSON.stringify(value, data.replacer);

/**
 * The variables that the `env` of each of `around` sets, from the outermost to the innermost, as far as they
 * are known. A block that holds the expression itself is not yet set there.
 */
export function variables(around: TemplateToken[], contexts: Contexts): Record<string, string> {
  const env: Record<string, string> = {};
  for (const token of around) {
    const block = isMapping(token) ? token.find("env") : undefined;
    if (!block || !isMapping(block) || around.includes(block)) continue;
    const set: Record<string, string | undefined> = {};
    for (const { key, value } of block) {
      try {
        set[key.toString()] = isBasicExpression(value)
          ? shown(evaluate(value.expression, value, { ...contexts, env }, () => true))
          : value.toString();
      } catch {
        // Unknown before a run, or wrong.
        set[key.toString()] = undefined;
      }
    }
    Object.assign(env, set);
  }
  return env;
}

/** The expressions of a value, each with its place: those in `${{ }}`, and an `if` without the braces. */
export function expressionsOf(
  value: TemplateToken,
): { expression: string; range: TemplateToken["range"] }[] {
  if (isBasicExpression(value)) return value.originalExpressions ?? [value];
  const condition = /^(?:job|step|snapshot)-if$/.test(value.definition?.key ?? "");
  return condition && isString(value) ? [{ expression: value.value, range: value.range }] : [];
}
