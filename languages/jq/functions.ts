/**
 * Writes `functions.json`, jq's builtin functions with this package's line on
 * each (builtins.ts), for the editor. Which functions there are the built jq
 * says itself (`builtins`); one without a line, or a line without its
 * function, fails the build. jq also names the functions of a C library that it
 * was built without (`gamma`, with musl): they only fail, so they are left out.
 * Run by modules/languages/jq.nix:
 *
 *   node languages/jq/functions.ts <jq.wasm> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { type Builtin, BUILTINS } from "./builtins.ts";
import { run } from "./engine.ts";

const nameOf = (signature: string) => signature.replace(/\(.*/, "");
/** jq's name for a form: `range($a; $b)` is `range/2`. */
const arityOf = (signature: string) => {
  const parameters = /\((.*)\)/.exec(signature)?.[1];
  return `${nameOf(signature)}/${parameters ? parameters.split(";").length : 0}`;
};

const [wasm, out] = process.argv.slice(2);
if (!wasm || !out) throw new Error("usage: functions.ts <jq.wasm> <out.json>");

const module = new WebAssembly.Module(readFileSync(wasm));
function jq(filter: string): { status: number; printed: string } {
  let printed = "";
  const { status, messages } = run(module, ["-n", "-c", filter], "", (_stream, text) => {
    printed += text;
  });
  return { status, printed: printed + messages.join("\n") };
}
const { status, printed } = jq("builtins | sort");
if (status !== 0) throw new Error(`jq ended with ${status}: ${printed}`);
const built = JSON.parse(printed) as string[];
const works = (name: string) =>
  !name.endsWith("/0") || !jq(`1 | ${nameOf(name.slice(0, -2))}`).printed.includes("at build time");

const functions: Builtin[] = BUILTINS.map(([forms, summary]) => {
  const signatures = forms.split(" | ");
  return { name: nameOf(signatures[0] ?? ""), signatures, summary };
});
const described = new Set(functions.flatMap((f) => f.signatures.map(arityOf)));
const without = built.filter((name) => !described.has(name) && works(name));
const unknown = [...described].filter((name) => !built.includes(name));
if (without.length > 0) throw new Error(`builtins.ts has no line on ${without.join(", ")}`);
if (unknown.length > 0) throw new Error(`jq has no ${unknown.join(", ")} (builtins.ts)`);

writeFileSync(out, `${JSON.stringify(functions)}\n`);
console.log(`${functions.length} functions, ${built.length} forms`);
