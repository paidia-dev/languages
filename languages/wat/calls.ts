/**
 * Which functions of a module a run calls. The reader's arguments name one, as
 * `wasmtime --invoke` takes it: `fib 10`. Without them it is `main`, or else
 * `_start`, if the module exports it without parameters; else every exported
 * function without parameters, in the module's order.
 */
import type { Export } from "./compiler.ts";
import { holds, parseArgument, showSignature } from "./values.ts";

export interface Call {
  name: string;
  args: unknown[];
  /** `fib(10)`. */
  shown: string;
  /** The types it returns. */
  results: string[];
  /** Why it is not called, of one among several. */
  skipped?: string;
}

export function plan(exports: Export[], argv: string[]): Call[] {
  const functions = exports.flatMap(({ name, signature }) =>
    signature ? [{ name, signature, bare: signature.params.length === 0 }] : [],
  );
  const list = () =>
    functions
      .map(({ name, signature }) => `  ${name} ${showSignature(signature)}`.trimEnd())
      .join("\n");

  const [wanted, ...given] = argv;
  if (wanted !== undefined) {
    const found = functions.find((f) => f.name === wanted);
    if (!found)
      throw new Error(
        functions.length > 0
          ? `the module exports no function "${wanted}". It exports:\n${list()}`
          : `the module exports no function "${wanted}", nor any other`,
      );
    const { params, results } = found.signature;
    const why = unheld(results);
    if (why) throw new Error(`${wanted} returns ${why}`);
    if (given.length !== params.length)
      throw new Error(
        `${wanted} takes ${params.length} argument${params.length === 1 ? "" : "s"} ${showSignature({ params, results: [] })}, got ${given.length}`,
      );
    const args = given.map((text, i) => parseArgument(text, params[i] ?? ""));
    return [{ name: wanted, args, shown: `${wanted}(${given.join(", ")})`, results }];
  }

  const main =
    functions.find((f) => f.bare && f.name === "main") ??
    functions.find((f) => f.bare && f.name === "_start");
  const chosen = main ? [main] : functions.filter((f) => f.bare);
  if (chosen.length === 0 && functions.length > 0)
    throw new Error(
      `every exported function takes arguments, so give a call as the arguments, such as: ${example(functions[0])}\nThe module exports:\n${list()}`,
    );
  return chosen.map(({ name, signature: { results } }) => {
    const why = unheld(results);
    if (why && main) throw new Error(`${name} returns ${why}`);
    return {
      name,
      args: [],
      shown: `${name}()`,
      results,
      ...(why ? { skipped: `not called: it returns ${why}` } : {}),
    };
  });
}

function example(f: { name: string; signature: { params: string[] } } | undefined): string {
  return [f?.name, ...(f?.signature.params.map((_, i) => String(i + 1)) ?? [])].join(" ");
}

function unheld(results: string[]): string | undefined {
  const type = results.find((result) => !holds(result));
  if (type === undefined) return undefined;
  return type === "v128"
    ? "a v128, which only a module can hold: return its lanes"
    : `an exception (${type}), which only a module can hold`;
}
