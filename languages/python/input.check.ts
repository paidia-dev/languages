/**
 * Checks that the reader's input reaches a Python program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `input()`
 * and `sys.stdin`, the second from `sys.argv`. Run by the `python-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input.py" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => (i.data as { stream: string; text: string }).text)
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
  "what a program printed is shown before it waits",
  async () => {
    const uri = pkg.open('import asyncio\nprint("one")\nawait asyncio.sleep(0.2)\nprint("two")\n');
    const shown: string[] = [];
    const { status } = await pkg.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      { timeoutMs: 60_000, onItems: (items) => shown.push(JSON.stringify(items)) },
    );
    const together = shown.some((s) => s.includes("one") && s.includes("two"));
    return { status, printed: together ? "together" : "apart" };
  },
  "apart",
);
await expect(
  "a stdin line and an argument reach the program",
  () =>
    stdout("import sys\nname = input()\nprint(name, sys.argv[1:])\n", {
      stdin: "Ada\n",
      argv: ["two words", "x"],
    }),
  "Ada ['two words', 'x']\n",
);
await expect(
  "sys.stdin reads every line, and sys.argv[0] is main.py",
  () =>
    stdout("import sys\nprint(sys.argv[0], [l.strip() for l in sys.stdin])\n", {
      stdin: "a\nb\n",
    }),
  "main.py ['a', 'b']\n",
);
await expect(
  "with no input the program sees an empty stdin and no arguments",
  () => stdout("import sys\nprint(repr(sys.stdin.read()), sys.argv)\n", {}),
  "'' ['main.py']\n",
);
await expect(
  "the next run does not see the last run's input",
  async () => {
    await stdout("pass\n", { stdin: "left over\n", argv: ["left"] });
    return stdout("import sys\nprint(repr(sys.stdin.read()), sys.argv)\n", {});
  },
  "'' ['main.py']\n",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
