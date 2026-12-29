/**
 * Checks what a Lua program has of the process it runs in: the reader's input
 * (`io.read`, `io.lines`, `io.stdin`) and arguments (`arg`), the two output
 * streams, `os.exit`, and the absence of files; the steps of a run; and what the
 * editor offers of the program's own tables. Run by the `lua-behaviour` check, under Node.js in
 * the world the sandbox frame gives a worker:
 *
 *   node languages/lua/behaviour.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";
import { cellsOf, stepText, traceOf } from "../trace.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { variant: 0 });

async function ask(
  output: "run" | "steps",
  text: string,
  input: { stdin?: string; argv?: string[] } = {},
) {
  const uri = pkg.open(text, { uri: "playground:///check/input.lua" });
  const trigger = output === "run" ? "run" : "demand";
  const result = await pkg.produce(
    { output, textDocument: { uri }, trigger, ...input },
    { timeoutMs: 60_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return result;
}

/** What `text` prints, each piece of stderr after a `!`, run with the reader's input. */
async function outcome(text: string, input: { stdin?: string; argv?: string[] }) {
  const result = await ask("run", text, input);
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

/** The steps of `text`, a line for each. */
async function stepped(text: string) {
  const { status, items } = await ask("steps", text);
  const { steps, more } = traceOf(items);
  return { status, steps, more, printed: steps.map(stepText).join("\n") };
}
await expect(
  "a step for each statement, with what it changed: objects, closures, loops, coroutines, errors",
  () =>
    stepped(`local Stack = {}
Stack.__index = Stack
function Stack:push(item)
  self[#self + 1] = item  -- on top
  return self
end
local stack = setmetatable({}, Stack)
stack:push("a"):push({
  size = 2,
})
local function counter()
  local count = 0
  return function() count = count + 1 end
end
local tick = counter()
tick()
for i = 1, 2 do
  local square = i * i
end
local squares = coroutine.wrap(function(n)
  coroutine.yield(n * n)
end)
print(squares(3))
pcall(function() error("no") end)
io.write("bye")
total = stack[3].size
`),
  [
    "local Stack = {} | Stack: {}, new",
    "Stack.__index = Stack",
    "local stack = setmetatable({}, Stack) | stack: {}, new",
    'stack:push("a"):push({ … | self: {} (same as stack), new | item: "a", new',
    'self[#self + 1] = item | stack: {"a"}, was {} | self: {"a"} (same as stack), was {}',
    'return self | returns: {"a"} (same as stack), new',
    'stack:push("a"):push({ … | self: {"a"} (same as stack), new | item: {size = 2}, new',
    'self[#self + 1] = item | stack: {"a", {size = 2}}, was {"a"} | self: {"a", {size = 2}} (same as stack), was {"a"}',
    'return self | returns: {"a", {size = 2}} (same as stack), new',
    "local tick = counter()",
    "local count = 0 | count: 0, new",
    "return function() count = count + 1 end | returns: function, new",
    "local tick = counter() | tick: function, new",
    "tick() | count: 0, new",
    "return function() count = count + 1 end | count: 1, was 0",
    "for i = 1, 2 do | i: 1, new",
    "local square = i * i | square: 1, new",
    "for i = 1, 2 do | i: 2, was 1",
    "local square = i * i | square: 4, new",
    "for i = 1, 2 do",
    "local squares = coroutine.wrap(function(n) \u2026 | squares: function, new",
    "print(squares(3)) | n: 3, new",
    "coroutine.yield(n * n)",
    'print(squares(3)) | Prints "9\\n".',
    'pcall(function() error("no") end)',
    'pcall(function() error("no") end)',
    'io.write("bye") | Prints "bye".',
    "total = stack[3].size | lua: main.lua:26: attempt to index a nil value (field 'integer index')\nstack traceback:\n\tmain.lua:26: in main chunk\n",
  ].join("\n"),
  "error",
);
await expect(
  "a step has, for the drawing, how many values a table holds and the number of the first, if they have any",
  async () => {
    const { status, steps } = await stepped(
      'local list, point = {5, "a, b"}, {x = 1}\nlocal both, n = {5, x = 1}, 1\n',
    );
    const cells = steps.slice(-1).flatMap(cellsOf);
    return { status, printed: cells.map((one) => `${one.name} ${one.count} ${one.first}`).join() };
  },
  "list 2 1,point 1 null,both 2 null,n undefined undefined",
);
await expect(
  "a program without an end has a thousand steps, and more",
  async () => {
    const { status, steps, more } = await stepped("local n = 0\nwhile true do n = n + 1 end\n");
    return { status, printed: `${steps.length} ${more}` };
  },
  "1000 true",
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
