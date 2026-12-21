/**
 * Checks of the built package that the conformance kit does not make: the reader's input and
 * arguments reach the program, `•Exit` ends it, a run starts fresh, hidden lines are not counted,
 * `explain` runs nothing, and CBQN has every system value the editor offers. Run by the
 * `bqn-input` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/bqn/input.check.ts <package-dir>
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import type { Reference } from "./help.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** The status of an output, and the text of its items. */
async function produce(
  text: string,
  input: {
    stdin?: string;
    argv?: string[];
    context?: { name: string; role: "setup"; text: string }[];
  } = {},
  output = "run",
) {
  const uri = pkg.open(text, { uri: "playground:///check/input.bqn" });
  const result = await pkg.produce(
    { output, textDocument: { uri }, trigger: output === "run" ? "run" : "change", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .map((i) => (typeof i.data === "string" ? i.data : ((i.data as { text?: string }).text ?? "")))
    .join("");
  return `${result.status}: ${printed}`;
}

let failed = 0;
function expect(name: string, got: string, want: string) {
  if (got === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
}

expect(
  "lines of stdin and the arguments reach the program",
  await produce("•Out •GetLine@\n•Show •GetLine@\n•Show •GetLine@\n•Show •args\n", {
    stdin: "Ada\n\n",
    argv: ["two words", "𝕩"],
  }),
  'ok: Ada\n⟨⟩\n@\n⟨ "two words" "𝕩" ⟩\n',
);
expect(
  "with neither there are none, whatever the run before had",
  await produce("•Show •GetLine@\n•Show •args\n"),
  "ok: @\n⟨⟩\n",
);
expect(
  "•Exit keeps what was printed",
  await produce('•Out "before"\n•Exit 3\n•Out "after"\n'),
  "error: before\nexit status 3\n",
);
expect("an assignment shows no value", await produce("a←5\n"), "ok: ");
expect("an expression shows its value", await produce("a←5\na+1 # six\n"), "ok: 6\n");
expect(
  "the lines of a hidden setup are not counted",
  await produce("F 1\nF b\n", { context: [{ name: "setup", role: "setup", text: "F←{𝕩}\nG←F" }] }),
  "error: Error: Undefined identifier\nmain.bqn:2:\n  F b\n    ^\n",
);
expect(
  "explain draws each statement and runs none",
  await produce('F←{𝕩+1}\n•Out "x" ⋄ F_ 2\n', {}, "explain"),
  `ok: ${await readFile(join(import.meta.dirname, "explain.expected"), "utf8")}`,
);

const { system } = JSON.parse(await readFile(join(dir, "reference.json"), "utf8")) as Reference;
for (const name of Object.keys(system)) {
  // In lower case a function is a value; a modifier is given its operands.
  const got = await produce(
    name.startsWith("•_")
      ? `F←+${name}${name.endsWith("_") ? "-" : ""}\n`
      : `value←${name.toLowerCase()}\n`,
  );
  if (got !== "ok: ") expect(`CBQN has ${name}`, got, "ok: ");
}

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
