/**
 * Checks that the reader's input reaches a Uiua program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `&sc`, `&rs`
 * and `&ru`, the second from `&args`. Run by the `uiua-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/uiua/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints and leaves on the stack, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input.ua" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .map((i) => (typeof i.data === "string" ? i.data : (i.data as { text: string }).text))
    .join("");
  return { status: result.status, printed };
}

let failed = 0;
async function expect(
  name: string,
  run: () => Promise<{ status: string; printed: string }>,
  want: string,
) {
  const { status, printed } = await run();
  if (status === "ok" && printed === want) console.log(`ok   ${name}`);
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

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
