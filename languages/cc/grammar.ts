/**
 * Writes the C and C++ TextMate grammars from Shiki's `@shikijs/langs` (MIT; the grammars are
 * jeff-hykin/better-c-syntax's and better-cpp-syntax's, MIT), with Shiki's licence, run in the
 * repository's node_modules by modules/languages/cc.nix:
 *
 *   node languages/cc/grammar.ts <out-dir>
 *
 * Writes `c.tmLanguage.json`, `cpp.tmLanguage.json` and `LICENSE.grammar`. A package holds one
 * grammar, so what these include of others goes: the assembly of an `asm` statement, the regular
 * expressions and shaders in some raw strings. The body of a C++ macro has a grammar of its own
 * there, a copy of C++'s that ends at the line's end: here it is C++.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: grammar.ts <out-dir>");
mkdirSync(out, { recursive: true });

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The grammar without the rules that include another one. */
function alone(node: Json): Json {
  if (Array.isArray(node))
    return node
      .map((n) =>
        n !== null && typeof n === "object" && !Array.isArray(n) && n["include"] === MACRO
          ? { include: "$self" }
          : alone(n),
      )
      .filter(
        (n) =>
          !(n !== null && typeof n === "object" && !Array.isArray(n)) ||
          typeof n["include"] !== "string" ||
          /^[#$]/.test(n["include"]),
      );
  if (node === null || typeof node !== "object") return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, alone(value)]));
}
const MACRO = "source.cpp.embedded.macro";

const { default: c } = await import("@shikijs/langs/c");
const { default: cpp } = await import("@shikijs/langs/cpp");
for (const [id, grammars] of Object.entries({ c, cpp })) {
  const grammar = grammars.find((g) => g.scopeName === `source.${id}`);
  if (!grammar) throw new Error(`${id}: no grammar source.${id}`);
  // Shiki asks for the grammars that `embeddedLangs` names.
  const written = alone(JSON.parse(JSON.stringify({ ...grammar, embeddedLangs: undefined })));
  writeFileSync(join(out, `${id}.tmLanguage.json`), `${JSON.stringify(written)}\n`);
}
copyFileSync(
  join(import.meta.dirname, "../../node_modules/@shikijs/langs/LICENSE"),
  join(out, "LICENSE.grammar"),
);
