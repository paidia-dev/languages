/**
 * Checks that the reader's input reaches a Python program: the `run` output
 * takes `stdin` and `argv`, and the program reads the first with `input()`
 * and `sys.stdin`, the second from `sys.argv`. A program without input asks the reader for each line, and
 * other programs run meanwhile. Run by the `python-input`
 * check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/input.check.ts <package-dir>
 */
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

let documents = 0;

/** The package where nobody can be asked for a line. */
const pkg = await startPackage(dir, { roles: ["outputs"], variant: 1 });

/** What `text` prints, run with the reader's input. */
async function stdout(
  text: string,
  input: { stdin?: string; argv?: string[]; session?: string },
  on = pkg,
) {
  const uri = on.open(text, { uri: `playground:///check/${++documents}.py` });
  const result = await on.produce(
    { output: "run", textDocument: { uri }, trigger: "run", ...input },
    { timeoutMs: 60_000 },
  );
  on.notify("textDocument/didClose", { textDocument: { uri } });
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
  ended = "ok",
) {
  const { status, printed } = await run();
  if (status === ended && printed === want) console.log(`ok   ${name}`);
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

await expect(
  "a program that needs input and has none says where to give it",
  async () => {
    const { status, printed } = await stdout('name = input("Name? ")\n', {});
    return { status, printed: printed.split("\n").slice(-3).join("\n") };
  },
  "EOFError: EOF when reading a line\nThe program reads input, and there was none: if the page has a field for it, type it there before Run.\n",
  "error",
);
await expect(
  "a program that ends with another status than 0 says so",
  () => stdout("import sys\nprint(1)\nsys.exit(3)\n", {}),
  "1\nThe program ended with exit status 3.\n",
  "error",
);
await expect(
  "one that ends with words of its own says only them",
  () => stdout('import sys\nsys.exit("no file")\n', {}),
  "no file\n",
  "error",
);
await pkg.close();

/** What a program shows that asks a reader who has these lines. */
async function asking(lines: string[], text: string, stdin = "") {
  const on = await startPackage(dir as string, {
    roles: ["outputs"],
    variant: 0,
    features: { input: lines },
  });
  try {
    return await stdout(text, { stdin }, on);
  } finally {
    await on.close();
  }
}
await expect(
  "a program asks for each line as it reads it, and then for the end",
  () =>
    asking(
      ["2", "Ada", "Grace Hopper", "λ"],
      'import sys\nnames = [input("Name? ") for _ in range(int(input("How many? ")))]\nprint(names, sys.stdin.buffer.readline(), sys.stdin.read() == "")\n',
    ),
  "How many? Name? Name? ['Ada', 'Grace Hopper'] b'\\xce\\xbb\\n' True\n",
);
await expect(
  "a program given its input asks for nothing, also at its end",
  () => asking(["typed"], "import sys\nprint([*sys.stdin], repr(sys.stdin.read()))\n", "one\n"),
  "['one\\n'] ''\n",
);
await expect(
  "a program that the reader gives no line says nothing of a field",
  async () => {
    const { status, printed } = await asking([], "input()\n");
    return { status, printed: printed.split("\n").slice(-2).join("\n") };
  },
  "EOFError: EOF when reading a line\n",
  "error",
);
await expect(
  "a task of a program that waits for a line waits too, and a callback that it cancels then does not run",
  () =>
    asking(
      ["Ada"],
      'import asyncio\nasync def tick():\n    print("tick")\nasyncio.create_task(tick())\nlate = asyncio.get_running_loop().call_later(0, print, "late")\nasync with asyncio.timeout(0):\n    print(input())\nlate.cancel()\nawait asyncio.sleep(0.05)\n',
    ),
  "Ada\ntick\n",
);
await expect(
  "so does a task that wakes from time.sleep meanwhile",
  () =>
    asking(
      ["1", "2"],
      'import asyncio, time\nasync def ask(prompt):\n    time.sleep(0.01)\n    return input(prompt)\nprint(await asyncio.gather(ask("a"), ask("b")))\n',
    ),
  "ab['1', '2']\n",
);

const both = await startPackage(dir, {
  roles: ["outputs"],
  variant: 0,
  features: { input: ["typed", "typed"] },
});
/**
 * A program that leaves much in the interpreter, waits in each way there is, and says what it finds of
 * it and how often it woke among another's things.
 */
const leaves = (name: string) => `import asyncio, contextlib, io, os, pathlib, sys, time, traceback
open("mine.py", "w").write("x = '${name}'\\n")
import mine
mine.__file__ = pathlib.Path(mine.__file__)
os.mkdir("${name}"); os.chdir("${name}"); sys.path.append("${name}")
with contextlib.redirect_stdout(io.StringIO()) as kept:
    print("${name}")
    def nap(): asyncio.run(asyncio.sleep(0.01))
    def lost(): return (os.path.basename(os.getcwd()), sys.path[-1], sys.argv[1:], sys.modules.get("mine")) != ("${name}", "${name}", ["${name}"], mine)
    strange = 0
    for _ in range(20):
        await asyncio.sleep(0.01); strange += lost()
        time.sleep(0.01); strange += lost()
        nap(); strange += lost()
    typed = input()
def fails(): raise ValueError  # ${name}
try: fails()
except ValueError: said = traceback.format_exc()
print(mine.x, strange, os.listdir(".."), kept.getvalue().split(), typed, "# ${name}" in said)
`;
const found = (name: string) => `${name} 0 ['mine.py', '${name}'] ['${name}'] typed True\n`;
const [one, two] = await Promise.all(
  ["one", "two"].map((name) => stdout(leaves(name), { argv: [name] }, both)),
);
await expect(
  "two programs under way at once find each their own files, modules, streams and arguments, however they wait",
  async () => ({
    status: `${one?.status} ${two?.status}`,
    printed: `${one?.printed}${two?.printed}`,
  }),
  found("one") + found("two"),
  "ok ok",
);
{
  // Stopped once it has printed: it waits for its line then.
  const uri = both.open(
    'state = "begun"\nprint("asks")\ntry:\n    input()\nfinally:\n    state = "stopped"\n',
    { uri: "playground:///check/stop.py" },
  );
  const stop = new AbortController();
  const stopped = await both
    .produce(
      { output: "run", textDocument: { uri }, trigger: "run", session: "stop" },
      { timeoutMs: 60_000, signal: stop.signal, onItems: () => stop.abort() },
    )
    .then(
      ({ status }) => status,
      (error: Error) => error.name,
    );
  await expect(
    "Stop ends a program that waits for a line, and leaves its session",
    async () => {
      const { status, printed } = await stdout("print(state)\n", { session: "stop" }, both);
      return { status: `${stopped} ${status} ${both.restarts}`, printed };
    },
    "stopped\n",
    "AbortError ok 0",
  );
}
{
  // One of the program's tasks asks while the program itself waits for something else.
  const stop = new AbortController();
  const uri = both.open(
    "import asyncio\nstate = 'begun'\nasync def ask():\n    print('asks')\n    input()\nt = asyncio.create_task(ask())\nawait asyncio.sleep(1000)\n",
    { uri: "playground:///check/task.py" },
  );
  await both
    .produce(
      { output: "run", textDocument: { uri }, trigger: "run", session: "stop" },
      { timeoutMs: 60_000, signal: stop.signal, onItems: () => stop.abort() },
    )
    .catch(() => {});
  await expect(
    "Stop ends the program too if another of its tasks waits for the line",
    async () => {
      const { status, printed } = await stdout(
        "print(state, t.done())\n",
        { session: "stop" },
        both,
      );
      return { status: `${status} ${both.restarts}`, printed };
    },
    "begun True\n",
    "ok 0",
  );
}
await both.close();

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
