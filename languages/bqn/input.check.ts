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
import type { Diagnostic } from "@paidia/protocol";
import { lateLines } from "../late-lines.check.ts";
import type { Reference } from "./help.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** The status of an output, and the text of its items. */
async function produce(
  text: string,
  { firstLine = 0, ...input }: { stdin?: string; argv?: string[]; firstLine?: number } = {},
  output = "run",
) {
  const uri = pkg.open(text, { uri: "playground:///check/input.bqn" });
  const result = await pkg.produce(
    {
      output,
      textDocument: { uri, text, firstLine },
      trigger: output === "run" ? "run" : "change",
      ...input,
    },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .map(({ data }) => {
      if (typeof data === "string") return data;
      if (!Array.isArray(data)) return (data as { text: string }).text;
      const [{ message, range }] = data as [Diagnostic];
      return `[${range.start.line + 1}:${range.start.character + 1} ${message}]`;
    })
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
  "ok: The program runs without input.\n@\n⟨⟩\n",
);
expect(
  "•Exit keeps what was printed",
  await produce('•Out "before"\n•Exit 3\n•Out "after"\n'),
  "error: before\nThe program ended with exit status 3.\n",
);
expect(
  "the devices behind the two streams are the run's output",
  await produce(
    '•Out "1"\n"/dev/stdout" •file.Chars "λ\n"\n"/dev/stderr" •file.Chars "err\n"\na←•file.Lines "/dev/stdin"\n•Show a\n',
    { stdin: "in" },
  ),
  'ok: 1\nλ\nerr\n⟨ "in" ⟩\n',
);
expect(
  "there is no terminal, and CBQN says that it cannot write to one",
  await produce('"/dev/tty" •file.Chars "hi"\n'),
  [
    `error: Error: Couldn't write to file "/dev/tty"`,
    "main.bqn:1:",
    '  "/dev/tty" •file.Chars "hi"',
    "             ^^^^^^^^^^^",
    `[1:12 Couldn't write to file "/dev/tty"]`,
  ].join("\n"),
);
expect("an assignment shows no value", await produce("a←5\n"), "ok: ");
expect(
  "nor does an export, or a value too large to draw",
  await produce("a←1\nb←2\n⟨a,b⟩⇐"),
  "ok: ",
);
expect("a large value is not drawn in vain", await produce("x←↕1e7"), "ok: ");
expect("an expression shows its value", await produce("a←5\na+1 # six\n"), "ok: 6\n");
expect(
  "the lines of a hidden setup are not counted",
  await produce("F←{𝕩}\nG←F\nF 1\nF b\n", { firstLine: 2 }),
  "error: Error: Undefined identifier\nmain.bqn:2:\n  F b\n    ^\n[4:3 Undefined identifier]",
);
expect(
  "nor are the lines at the start of the document that the reader does not see",
  await produce("F←{𝕩+1‿2}\n\nF 1‿2‿3\n", { firstLine: 2 }),
  [
    "error: Error: 𝕨+𝕩: Expected equal shape prefix (⟨3⟩ ≡ ≢𝕨, ⟨2⟩ ≡ ≢𝕩)",
    "setup.bqn:1:",
    "  F←{𝕩+1‿2}",
    "      ^",
    "main.bqn:1:",
    "  F 1‿2‿3",
    "  ^",
    "[3:1 𝕨+𝕩: Expected equal shape prefix (⟨3⟩ ≡ ≢𝕨, ⟨2⟩ ≡ ≢𝕩)]",
  ].join("\n"),
);
expect("and their value is not the program's", await produce("1+1\n", { firstLine: 1 }), "ok: ");
expect(
  "an error only in those has no mark",
  await produce("•Nope 1\n\n1", { firstLine: 2 }),
  "error: Error: Unknown system function •nope\n",
);
expect(
  "the message is the error's, not what the program wrote to stderr",
  await produce('•term.ErrRaw "Error: mine"\n!"theirs"\n'),
  'error: Error: mineError: theirs\nmain.bqn:2:\n  !"theirs"\n  ^\n[2:1 theirs]',
);
expect(
  "one that printed much and then computes shows each line as it prints it",
  await lateLines(
    pkg,
    [
      "_while_←{𝔽⍟𝔾∘𝔽_𝕣_𝔾∘𝔽⍟𝔾𝕩}",
      "{•Out •Fmt 𝕩}¨↕600",
      "start←•MonoTime@",
      "⊢_while_{𝕊: 0.5>(•MonoTime@)-start}0",
      '•Out "step"',
      '•Out "loss"',
      "⊢_while_{𝕊: 1}0",
    ].join("\n"),
    600,
  ),
  "step loss",
);
const explained = await readFile(join(import.meta.dirname, "explain.expected"), "utf8");
expect(
  "explain draws each statement and runs none",
  await produce('F←{𝕩+1}\n•Out "x" ⋄ F_ 2\n', {}, "explain"),
  `ok: ${explained}`,
);
expect(
  "explain leaves out the lines the reader does not see",
  await produce('F←{𝕩+1}\n•Out "x" ⋄ F_ 2\n', { firstLine: 1 }, "explain"),
  `ok: ${explained.slice(explained.indexOf(" •Out"))}`,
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
