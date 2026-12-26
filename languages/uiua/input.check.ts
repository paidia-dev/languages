/**
 * Checks what a Uiua program gets and gives: the reader's input, by `&sc`, `&rs` and `&ru`, their
 * arguments, by `&args`; and the errors, the remarks and their places, also after lines that the
 * reader does not see. Run by the `uiua-input` check, under Node.js in the world the sandbox frame
 * gives a worker:
 *
 *   node languages/uiua/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import type { Diagnostic } from "@paidia/worker";
import { lateLines } from "../late-lines.check.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints and leaves on the stack, run with the reader's input. */
async function stdout(
  text: string,
  { firstLine = 0, ...input }: { stdin?: string; argv?: string[]; firstLine?: number } = {},
) {
  const uri = pkg.open(text, { uri: "playground:///check/input.ua" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri, text, firstLine }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  // A diagnostic as its line and message, the rest as its text.
  const printed = result.items
    .map((i) =>
      Array.isArray(i.data)
        ? (i.data as Diagnostic[]).map((d) => `${d.range.start.line}: ${d.message}\n`).join("")
        : typeof i.data === "string"
          ? i.data
          : (i.data as { text: string }).text,
    )
    .join("");
  return { status: result.status, printed };
}

let failed = 0;
async function expect(
  name: string,
  run: () => Promise<{ status: string; printed: string }>,
  want: string,
  as = "ok",
) {
  const { status, printed } = await run();
  if (status === as && printed === want) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(
      `FAIL ${name}: ${status} ${JSON.stringify(printed)}, wanted ${JSON.stringify(want)}`,
    );
  }
}

await expect(
  "a stdin line and an argument reach the program",
  () => stdout("&p &sc\n≡◇&p ↘1&args\n", { stdin: "Ada\n", argv: ["two words", "x"] }),
  "Ada\ntwo words\nx\n",
);
await expect(
  "&rs and &ru read the rest, and the end of the input is seen",
  () => stdout('&p &rs3 0\n&p &ru":"0\n&pf &rs∞0\n&sc\n', { stdin: "abcde:f\ng" }),
  "abc\nde:\nf\ng0\n",
);
await expect(
  "with no input the program sees an empty stdin and only its own name",
  () => stdout("⧻&rs∞0\n⧻&args\n", {}),
  "0\n1\n",
);
await expect(
  "the next run does not see the last run's input",
  async () => {
    await stdout("&sc\n", { stdin: "left over\n", argv: ["left"] });
    return stdout("⧻&rs∞0\n⧻&args\n", {});
  },
  "0\n1\n",
);
await expect(
  "an assertion that fails ends the run",
  () => stdout('&p "before"\n⍤"must be equal" =1 2\n&p "after"\n5\n'),
  'before\nError: must be equal\n  at 2:1\n2 | ⍤"must be equal" =1 2\n    ─\n1: must be equal\n',
  "error",
);
await expect(
  "lines count from the reader's first, and an error's place in a hidden one says so",
  () => stdout('F ← ⍤"no"0\n\n1\nF 5\n', { firstLine: 2 }),
  '1\n5\nError: no\n  at setup.ua:1:5\n1 | F ← ⍤"no"0\n        ─\n  in F at 2:1\n3: no\n',
  "error",
);
await expect(
  "a value that the hidden lines leave is not shown",
  () => stdout("Double ← ×2\nDouble 21\nDouble 4\n", { firstLine: 2 }),
  "8\n",
);
await expect(
  "&exit ends the run with its status",
  () => stdout("&p 1\n&exit 3\n&p 2\n"),
  "1\nThe program ended with exit status 3.\n",
  "error",
);
await expect("and the next run works", () => stdout("&p 1\n&exit 0\n&p 2\n"), "1\n");

await expect(
  "one that printed much and then computes shows each line as it prints it",
  async () => ({
    status: "ok",
    printed: await lateLines(
      pkg,
      ["≡&p⇡600", "◌⍢(+1|<3000000)0", '&p "step"', '&p "loss"', "⍢(+1|≥0)0"].join("\n"),
      600,
    ),
  }),
  "step loss",
);

await expect("the clock counts from 1970", () => stdout("×<4e9⟜(>1.7e9) now\n"), "1\n");
await expect(
  "&ims shows a picture among what is printed, of any size, and refuses what is none",
  async () => {
    const { status, printed } = await stdout('&p "a"\n&ims [0_1 1_0]\n&p "b"\n&ims "text"\n');
    return { status, printed: printed.replace(/<svg.*?<\/svg>/, "<svg>").split("\n  at")[0] ?? "" };
  },
  "a\n<svg>b\nError: &ims shows numbers from 0 to 1 of rank 2, or of rank 3 with 1 to 4 channels last, not a rank-1 character array",
  "error",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
