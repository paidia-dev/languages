/**
 * Checks what a Lua program has of the process it runs in: the reader's input
 * (`io.read`, `io.lines`, `io.stdin`) and arguments (`arg`), the two output
 * streams, `os.exit`, and the absence of files; and what the editor offers of
 * the program's own tables. Run by the `lua-behaviour` check, under Node.js in
 * the world the sandbox frame gives a worker:
 *
 *   node languages/lua/behaviour.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { variant: 0 });

/** What `text` prints, each piece of stderr after a `!`, run with the reader's input. */
async function outcome(text: string, input: { stdin?: string; argv?: string[] }) {
  const uri = pkg.open(text, { uri: "playground:///check/input.lua" });
  const result = await pkg.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const printed = result.items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => i.data as { stream: string; text: string })
    .map(({ stream, text }) => (stream === "stderr" ? `!${text}` : text))
    .join("");
  return { status: result.status, printed };
}

let failed = 0;
async function expect(
  name: string,
  run: () => Promise<{ status: string; printed: string }>,
  want: string,
  ends = "ok",
) {
  const { status, printed } = await run();
  if (status === ends && printed === want) console.log(`ok   ${name}`);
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
    outcome("local name = io.read()\nprint(name, arg[1], arg[2], #arg)\n", {
      stdin: "Ada\n",
      argv: ["two words", "x"],
    }),
  "Ada\ttwo words\tx\t2\n",
);
await expect(
  "io.read takes Lua's formats, io.lines and io.stdin:lines read the rest",
  () =>
    outcome(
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
  () => outcome("print(io.read(), io.read('a'), #arg, arg[0])\n", {}),
  "!The program runs without input.\nnil\t\t0\tmain.lua\n",
);
await expect(
  "the next run does not see the last run's input",
  async () => {
    await outcome("print(io.read())\n", { stdin: "left over\n", argv: ["left"] });
    return outcome("print(io.read(), arg[1])\n", {});
  },
  "!The program runs without input.\nnil\tnil\n",
);
await expect(
  "warn writes to stderr after @on, in its order with stdout",
  () => outcome('warn("unseen")\nwarn("@on")\nprint(1)\nwarn("care", "ful")\nprint(2)\n', {}),
  "1\n!Lua warning: !care!ful!\n2\n",
);
for (const call of ["os.exit()", "os.exit(0)", "os.exit(true, true)", "os.exit(256)"])
  await expect(
    `${call} ends the run well, through pcall and a coroutine`,
    () =>
      outcome(
        `io.write("a")\npcall(coroutine.wrap(function() ${call} end))\nprint("not reached")\n`,
        {},
      ),
    "a",
  );
for (const [call, status] of [
  ["os.exit(3)", 3],
  ["os.exit(false)", 1],
] as const)
  await expect(
    `${call} ends the run as an error that names the status`,
    () => outcome(`print("a")\n${call}\n`, {}),
    `a\n!The program ended with exit status ${status}.\n`,
    "error",
  );
await expect(
  "after os.exit the next run has streams and input of its own",
  async () => {
    await outcome('io.read(1)\nio.stdout:setvbuf("full")\nio.write("lost?")\nos.exit()\n', {
      stdin: "left over",
    });
    await outcome('io.read(1)\nio.stdout:setvbuf("full")\n', { stdin: "left over" });
    return outcome("print(io.read('a'))\n", { stdin: "new" });
  },
  "new\n",
);
await expect(
  "a file that is not there is an error at the program's line",
  () => outcome('print(io.open("a.txt"))\nfor l in io.lines("data.txt") do end\n', {}),
  "nil\ta.txt: No such file or directory\t44\n" +
    "!lua: main.lua:2: cannot open file 'data.txt' (No such file or directory)\nstack traceback:\n" +
    "\t[C]: in field 'lines'\n\tmain.lua:2: in main chunk\n",
  "error",
);

/** The labels offered at the end of `text`. */
async function offered(text: string) {
  const uri = pkg.open(text, { uri: "playground:///check/completion.lua" });
  const lines = text.split("\n");
  const position = { line: lines.length - 1, character: (lines.at(-1) ?? "").length };
  const items = (await pkg.request("textDocument/completion", {
    textDocument: { uri },
    position,
  })) as { label: string }[];
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return { status: "ok", printed: items.map((i) => i.label).join(" ") };
}
const DOG = 'local Dog = { name = "Rex" }\nfunction Dog.wag() end\nfunction Dog:bark() end\n';
await expect(
  "after `Dog.` come the fields of the declared table",
  () => offered(`${DOG}Dog.`),
  "name wag bark",
);
await expect(
  "after `Dog:` come its functions, and none of a string's",
  () => offered(`${DOG}Dog:`),
  "wag bark",
);
for (const [name, text, want] of [
  ["an object that `setmetatable` makes", "local d = setmetatable({}, Dog)\nd:", "wag bark"],
  [
    "one with a field",
    'local d = setmetatable({ name = "x", age = 1 }, Dog)\nd.',
    "name age wag bark",
  ],
  [
    "a class that inherits",
    "local Puppy = setmetatable({}, { __index = Dog })\nfunction Puppy:play() end\nPuppy:",
    "play wag bark",
  ],
  ["a field with the name of a table", "obj.Dog.", ""],
  ["a table in a table", "local M = { util = {} }\nfunction M.util.go() end\nM.util.", "go"],
  ["the standard input", "io.stdin:", "lines read"],
] as const)
  await expect(
    `after ${name} come its own, and none of a string's`,
    () => offered(DOG + text),
    want,
  );
await expect(
  "a run leaves the next no variable",
  async () => {
    await outcome("leftover = 1\n", {});
    return outcome("print(leftover)\n", {});
  },
  "nil\n",
);
await expect(
  "a wrong argument is told at the program's line, without the frames of what stands in for `io`",
  () => outcome("io.write({})\n", {}),
  "!lua: main.lua:1: bad argument #1 to 'write' (string expected, got table)\nstack traceback:\n\t[C]: in field 'write'\n\tmain.lua:1: in main chunk\n",
  "error",
);
await expect(
  "hover knows a method that comes from the metatable",
  async () => {
    const text = `${DOG}local d = setmetatable({}, Dog)\nd:bark()`;
    const uri = pkg.open(text, { uri: "playground:///check/hover.lua" });
    const said = await pkg.request("textDocument/hover", {
      textDocument: { uri },
      position: { line: 4, character: 3 },
    });
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
    const { value } = (said as { contents: { value: string } } | null)?.contents ?? { value: "" };
    return { status: "ok", printed: value };
  },
  "```lua\nfunction Dog:bark()\n```\n\nDeclared on line 3.",
);

await pkg.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
