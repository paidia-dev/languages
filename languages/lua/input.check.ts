/**
 * Checks that the reader's input reaches a Lua program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `io.read`,
 * `io.lines` and `io.stdin`, the second from `arg`. Run by the `lua-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/lua/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

/** What `text` prints on stdout, run with the reader's input. */
async function stdout(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input.lua" });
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
  "a stdin line and an argument reach the program",
  () =>
    stdout("local name = io.read()\nprint(name, arg[1], arg[2], #arg)\n", {
      stdin: "Ada\n",
      argv: ["two words", "x"],
    }),
  "Ada\ttwo words\tx\t2\n",
);
await expect(
  "io.read takes Lua's formats, io.lines and io.stdin:lines read the rest",
  () =>
    stdout(
      [
        'local n, m = io.read("n", "n")',
        "local line = io.read()",
        "local first = io.read('L')",
        "local rest = {}",
        "for l in io.lines() do rest[#rest + 1] = l end",
        "print(n + m, line == '', first, table.concat(rest, '|'), io.read(), io.read('a'))",
        "",
      ].join("\n"),
      { stdin: "3 4.5\nfirst\nb\nc\n" },
    ),
  "7.5\ttrue\tfirst\n\tb|c\tnil\t\n",
);
await expect(
  "with no input the program sees an empty stdin and no arguments",
  () => stdout("print(io.read(), io.read('a'), #arg, arg[0])\n", {}),
  "nil\t\t0\tmain.lua\n",
);
await expect(
  "the next run does not see the last run's input",
  async () => {
    await stdout("print(io.read())\n", { stdin: "left over\n", argv: ["left"] });
    return stdout("print(io.read(), arg[1])\n", {});
  },
  "nil\tnil\n",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
