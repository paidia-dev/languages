/**
 * What a session of the Python package keeps, and what it keeps apart (docs/plan.md L66). Run by
 * the `python-session` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/python/session.check.ts <package-dir>
 */
import { startSessions } from "../sessions.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: session.check.ts <package-dir>");

const { pkg, run, cells, expect, level, close } = await startSessions(dir);

/** A run of `code` that is stopped once it has printed. */
async function stopped(session: string | undefined, code: string) {
  const stop = new AbortController();
  return run(session, code, {}, { signal: stop.signal, onItems: () => stop.abort() });
}

await cells(
  "a cell sees what the ones before it define",
  [
    ["a", "import math\nr = 2\n"],
    ["a", "def area():\n    return math.pi * r**2\n"],
    ["a", "r = 1\nprint(round(area(), 2))\n"],
  ],
  "3.14\n",
);
await cells("another session does not", [["b", "print('r' in globals())\n"]], "False\n");
await cells(
  "a run without a session does not",
  [[undefined, "print('r' in globals())\n"]],
  "False\n",
);
await cells(
  "and a session sees nothing of such a run",
  [
    [undefined, "r = 3\n"],
    ["a", "print(r)\n"],
  ],
  "1\n",
);
await cells(
  "a cell run again works on what is there",
  [
    ["again", "n = 1\n"],
    ["again", "n += 1\n"],
    ["again", "n += 1\n"],
    ["again", "print(n)\n"],
  ],
  "3\n",
);
await cells("a cell shows the value of its last expression", [["a", "x = 6\nx * 7\n"]], "42\n");
await cells("but not None, or before a ;", [["a", "x * 7;\n"]], "");
await cells("a playground without a session shows none", [[undefined, "6 * 7\n"]], "");
const html = await run(
  "a",
  "class Mark:\n    def _repr_html_(self): return '<mark>42</mark>'\nprint('text')\nMark()\n",
);
expect(
  "a value with HTML of its own is shown as that, its class and other values as text",
  html.text === "text\n" &&
    html.kinds.join() === "text/html" &&
    (await run("a", "Mark\n")).text === "<class '__main__.Mark'>\n",
  html,
);
await cells(
  "a session's classes are __main__'s",
  [
    ["a", "import pickle\nclass P:\n    x: 'Q'\nclass Q: pass\n"],
    [
      "a",
      "import typing\ntyping.get_type_hints(P)['x'] is Q, type(pickle.loads(pickle.dumps(P()))) is P\n",
    ],
  ],
  "(True, True)\n",
);

const failing = await run("a", "kept = 5\nr = 1 / 0\nlost = 6\n");
const after = await run("a", "print(kept, r, 'lost' in globals())\n");
expect(
  "an error leaves what the cell did before it",
  failing.status === "error" &&
    failing.diagnostics[0]?.range.start.line === 1 &&
    after.text === "5 1 False\n",
  [failing, after],
);

await run("trace", "def halve(n):\n    return 1 / n  # here\n");
const trace = await run("trace", "print('x')\nhalve(0)\n");
expect(
  "a traceback shows the lines of an earlier cell, and the mark is in the one that ran",
  trace.status === "error" &&
    trace.text.includes('File "<run 1>", line 2, in halve\n    return 1 / n  # here\n') &&
    trace.text.includes('File "<run 2>", line 2, in <module>\n    halve(0)\n') &&
    trace.diagnostics.length === 1 &&
    trace.diagnostics[0]?.range.start.line === 1,
  trace,
);

const given = await run("a", "name = input()\nimport sys\n", {
  stdin: "Ada\nGrace\n",
  argv: ["one"],
});
const read = await run("a", "print(name, sys.argv[1:], repr(sys.stdin.read()))\n", {
  stdin: "Emmy\n",
});
expect(
  "each cell reads its own input",
  given.status === "ok" && read.text === "Ada [] 'Emmy\\n'\n",
  [given, read],
);

const hidden = await run("hidden", "base = 40\ntwo = 2\ntwo\nbase + two\n", {}, {}, 3);
// In a session the page sends the text that it has not run yet.
const uri = pkg.open("left out\nbase + 1\n");
const document = await run("hidden", "", {
  textDocument: { uri, text: "base + 1\n", firstLine: 0 },
});
expect(
  "the hidden parts run first and show no value; a cell runs only the text it is sent",
  hidden.text === "42\n" && document.text === "41\n",
  [hidden, document],
);

await cells(
  "modules and files of a session's own stay in it",
  [
    ["files", "import os\nopen('mine.py', 'w').write('x = 1\\n');\n"],
    ["files", "import mine\nmine.y = 2\n"],
    [undefined, "import os\nopen('mine.py', 'w').write('x = 3\\n')\nimport mine\n"],
    ["files", "import sys\nsys.path.append('/x'); os.mkdir('d'); os.chdir('d')\n"],
    ["files", "import mine\nprint(mine.x, mine.y, os.listdir('..'), sys.path[-1])\n"],
  ],
  "1 2 ['mine.py', 'd'] /x\n",
);
await cells(
  "a run without a session finds none of them",
  [
    [
      undefined,
      "import os, sys\nprint(os.listdir('.'), os.path.basename(os.getcwd()), 'mine' in sys.modules, '/x' in sys.path)\n",
    ],
  ],
  "[] pyodide False False\n",
);

const TICKS =
  "import asyncio\nticks = 0\nasync def tick():\n    global ticks\n    while True:\n        ticks += 1\n        print('tick')\n        await asyncio.sleep(0.01)\ntask = asyncio.create_task(tick())\nawait asyncio.sleep(0.05)\n";
await run("tasks", TICKS);
const beside = await run(undefined, "import asyncio\nawait asyncio.sleep(0.1)\nprint('alone')\n");
const ticking = await run(
  "tasks",
  "before = ticks\nawait asyncio.sleep(0.05)\nprint(ticks > before)\n",
);
await run(undefined, TICKS);
const ended = await run(
  undefined,
  "import asyncio\nawait asyncio.sleep(0.1)\nprint(len(asyncio.all_tasks()))\n",
);
expect(
  "a task goes on in its session and prints into no other run; without one it ends with the run",
  beside.text === "alone\n" &&
    ticking.text.includes("tick\n") &&
    ticking.text.includes("True\n") &&
    // The session's, and the run's own.
    ended.text === "2\n",
  [beside, ticking, ended],
);

const quiet = await run(
  undefined,
  "import asyncio, time\nasync def nap():\n    time.sleep(1000)\nasync def fails():\n    raise ValueError\ndef handles():\n    try: asyncio.run(fails())\n    except ValueError: print('handled')\nasyncio.create_task(nap())\nawait asyncio.sleep(0.05)\nhandles()\n",
);
expect(
  "no error is shown of what a program waited for in the middle of a step: not one that it handles, nor that of a task that sleeps at its end",
  quiet.status === "ok" && quiet.text === "handled\n",
  quiet,
);

const WAITS =
  "import asyncio\nstate = 'begun'\nother = asyncio.create_task(asyncio.sleep(1000))\nprint(state)\ntry:\n    await asyncio.sleep(1000)\nfinally:\n    print('late')\n    state = 'stopped'\n";
const stop = await stopped("a", WAITS);
const still = await run("a", "print(state, other.cancelled(), kept)\n");
expect(
  "Stop ends a cell that waits, with its tasks, and leaves the session",
  stop.status === "AbortError" && still.text === "stopped True 5\n" && pkg.restarts === 0,
  [stop, still, pkg.restarts],
);
const PRINTS =
  "import asyncio\nn = 0\nwhile True:\n    n += 1\n    print(n)\n    await asyncio.sleep(0)\n";
for (const session of ["a", undefined]) {
  const first = await stopped(session, PRINTS);
  const next = await run(session, "print('next')\n");
  expect(
    `Stop ends a program that prints, ${session ? "in" : "without"} a session`,
    first.status === "AbortError" && next.text === "next\n" && pkg.restarts === 0,
    [first, next, pkg.restarts],
  );
}
{
  // Pyodide suspends these in the middle of a step.
  const naps = {
    "time.sleep": "import time\nwhile True:\n    time.sleep(0.01)\n",
    "an asyncio.run inside a function":
      "import asyncio\ndef main():\n    asyncio.run(asyncio.sleep(1000))\nmain()\n",
    "tasks that sleep":
      "import asyncio, time\nasync def nap():\n    time.sleep(1000)\nawait asyncio.gather(nap(), nap())\n",
  };
  for (const [name, code] of Object.entries(naps)) {
    const first = await stopped("a", `state = 'naps'\nprint(state)\n${code}`);
    const next = await run("a", "print(state, kept)\n");
    expect(
      `Stop ends a cell that waits in ${name}, and leaves the session`,
      first.status === "AbortError" && next.text === "naps 5\n" && pkg.restarts === 0,
      [first, next, pkg.restarts],
    );
  }
}
{
  // The second run waits for its turn when the first is stopped; the third is stopped as it waits.
  const stop = new AbortController();
  const both = await Promise.all([
    run("turn", `n = 1\n${WAITS}`, {}, { signal: stop.signal, onItems: () => stop.abort() }),
    // With a signal of its own, or the host sends it before the first.
    run("turn", "print('second', state)\n", {}, { signal: new AbortController().signal }),
    run("turn", "state = 'never'\n", {}, { signal: stop.signal }),
  ]);
  const last = await run("turn", "print('last', state)\n");
  expect(
    "a cell that waits for its turn runs after the one that is stopped",
    both[0].status === "AbortError" &&
      both[1].text === "second stopped\n" &&
      both[2].status === "AbortError" &&
      last.text === "last stopped\n" &&
      pkg.restarts === 0,
    [both, last, pkg.restarts],
  );
}

{
  // The first waits longer than the second may take.
  const [slow, quick] = await Promise.all([
    run("limit", "import asyncio\nawait asyncio.sleep(4)\nprint('slow')\n"),
    run("limit", "print('quick')\n", {}, { timeoutMs: 2500 }),
  ]);
  expect(
    "the time a cell waits for the one before it does not count against its limit",
    slow.text === "slow\n" && quick.text === "quick\n" && pkg.restarts === 0,
    [slow, quick, pkg.restarts],
  );
}

for (const [name, forget] of [
  ["reset", () => pkg.request("playground/reset", { session: "a" })],
  ["release", async () => pkg.notify("playground/release", { refs: [], sessions: ["a"] })],
] as const) {
  await run("a", "r = 1\n");
  await run("kept", "r = 2\n");
  await forget();
  const gone = await run("a", "print('r' in globals())\n");
  const other = await run("kept", "print(r)\n");
  expect(`${name} forgets the session it names`, gone.text === "False\n" && other.text === "2\n", [
    gone,
    other,
  ]);
}
{
  const waits = run("mid", "import asyncio\nr = 1\nawait asyncio.sleep(0.2)\nprint(r)\n");
  await new Promise((resolve) => setTimeout(resolve, 100));
  await pkg.request("playground/reset", { session: "mid" });
  const [mid, next] = [await waits, await run("mid", "print('r' in globals())\n")];
  expect(
    "a session forgotten during its run: the run ends, the next one starts anew",
    mid.text === "1\n" && next.text === "False\n",
    [mid, next],
  );
}
{
  // A task that no `cancel` ends, and writes whenever it is its turn, also what cannot be removed as it is.
  await run("over", "open('mine.txt', 'w').close()\n");
  await run(
    "stays",
    "import asyncio, os\nasync def stay():\n    while True:\n        try: await asyncio.sleep(0.01)\n        except BaseException: pass\n        print('stays')\n        os.makedirs('stays/more', exist_ok=True)\n        os.chmod('stays', 0o500)\nt = asyncio.create_task(stay())\n",
  );
  await pkg.request("playground/reset", { session: "stays" });
  const lists =
    "import asyncio, os\nfor _ in range(6): await asyncio.sleep(0.02)\nprint(os.listdir('.'))\n";
  const [over, alone] = await Promise.all([run("over", lists), run(undefined, lists)]);
  expect(
    "what a forgotten session's task still writes reaches no other program, and stops none",
    over.text === "['mine.txt']\n" && alone.text === "[]\n" && pkg.restarts === 0,
    [over, alone, pkg.restarts],
  );
}
{
  // What `shutil.rmtree` cannot remove: directories that may not be written or read, and a link.
  await run("locks", "open('mine.txt', 'w').close()\n");
  const locks = await run(
    undefined,
    "import os\nos.makedirs('locked/more'); os.chmod('locked', 0o500); os.mkdir('shut'); os.chmod('shut', 0)\nos.symlink('/tmp', 'link'); os.chmod('.', 0o500)\n",
  );
  const lists =
    "import os\nprint(os.listdir('.'), [n for n in os.listdir('/home/sessions') if os.path.lexists(f'/home/sessions/{n}/link')])\n";
  const [next, cell] = [await run(undefined, lists), await run("locks", lists)];
  expect(
    "what a program left in its directory is removed whatever its permissions, and stops no other",
    locks.status === "ok" &&
      next.text === "[] []\n" &&
      cell.text === "['mine.txt'] []\n" &&
      pkg.restarts === 0,
    [locks, next, cell, pkg.restarts],
  );
}
{
  // What the collector frees, the unfinished generator's `finally` and `__del__`, runs after the program.
  const leaves =
    "import asyncio\nclass Held:\n    def __del__(self): self.write('freed')\n    def write(self, text): print(text); open('log.txt', 'w').write(text)\nasync def numbers():\n    try:\n        for i in range(9): yield i\n    finally:\n        await asyncio.sleep(0.03)\n        held.write('closed')\nheld, source = Held(), numbers()\nasync for n in source: break\nprint('ends')\n";
  const keeps =
    "import asyncio\nopen('log.txt', 'w').write('mine')\nfor _ in range(9): await asyncio.sleep(0.02)\nprint(open('log.txt').read())\n";
  const beside = [run("log", keeps), run(undefined, keeps)];
  await new Promise((resolve) => setTimeout(resolve, 50));
  const left = await run(undefined, leaves);
  const [cell, program] = await Promise.all(beside);
  const next = await run("log", "print(open('log.txt').read())\n");
  expect(
    "what a program leaves to be freed prints and writes among no other's things",
    left.text === "ends\n" && [cell, program, next].every((one) => one?.text === "mine\n"),
    [left, cell, program, next],
  );
}
{
  // The first writes a character in two parts, and the second one of its own between them.
  const [raw, other] = await Promise.all([
    run(
      undefined,
      "import asyncio, os\nawait asyncio.sleep(0.05)\nos.write(1, 'é'.encode()[:1])\nawait asyncio.sleep(0.1)\nos.write(1, 'é'.encode()[1:])\nos.write(2, b'!')\n",
    ),
    run(undefined, "import asyncio, os\nawait asyncio.sleep(0.1)\nos.write(1, 'ü'.encode())\n"),
  ]);
  expect(
    "what is written past sys.stdout is shown with its own program",
    raw.text === "é!" && other.text === "ü",
    [raw, other],
  );
}
{
  // The directory with the programs' cannot be written: nothing can be put in or taken out.
  const [first, second] = await Promise.all([
    run(
      undefined,
      "import asyncio, os\nos.chmod('/home', 0o500)\ntry: await asyncio.sleep(0.1)\nfinally: os.chmod('/home', 0o777)\nprint('went on')\n",
    ),
    run(undefined, "import asyncio\nawait asyncio.sleep(0.05)\nprint('second')\n"),
  ]);
  const next = await run(undefined, "print('next')\n");
  expect(
    "a program whose things cannot be exchanged ends with that error, and the next runs",
    first.text.includes("PermissionError") &&
      !first.text.includes("went on") &&
      second.status !== "timeout" &&
      next.text === "next\n" &&
      pkg.restarts === 0,
    [first, second, next, pkg.restarts],
  );
}

for (const [name, body, text] of [
  ["`sys.exit()` in asyncio.run ends its program", "asyncio.run(leave())", /^$/],
  ["`sys.exit()` in a task of a group does", "asyncio.run(group())", /^$/],
  [
    "in a task that nobody awaits it is an error",
    "asyncio.run(alone())",
    /SystemExit: 0\n+went on\n$/,
  ],
] as const) {
  const { restarts } = pkg;
  await run("stays-on", "r = 1\n");
  const beside = run(
    undefined,
    "import asyncio\nfor _ in range(6): await asyncio.sleep(0.02)\nprint('beside')\n",
  );
  const left = await run(
    undefined,
    `import asyncio, sys\nasync def leave(): sys.exit(0)\nasync def group():\n    async with asyncio.TaskGroup() as g: g.create_task(leave())\n    print('not here')\nasync def alone():\n    t = asyncio.create_task(leave())\n    await asyncio.sleep(0.02)\n    print('went on')\ndef main(): ${body}\nmain()\n`,
  );
  const [other, cell] = [await beside, await run("stays-on", "print(r)\n")];
  expect(
    `${name}, and no other program hears of it`,
    left.status === "ok" &&
      text.test(left.text) &&
      other.text === "beside\n" &&
      cell.text === "1\n" &&
      pkg.restarts === restarts,
    [left, other, cell, pkg.restarts],
  );
}

// Four megabytes each, held by a function and by an object that holds itself.
const HOLDS =
  "class Node: pass\nnode = Node()\nnode.me, node.big = node, list(range(100_000))\ndef f(): return node\n";
await level("a cell", "many", `${HOLDS}len(f().big)\n`, /^100000\n$/, 4);
await level("a program", undefined, `${HOLDS}print(len(f().big))\n`, /^100000\n$/, 4);

// What ends the worker ends its sessions.
for (const [name, code, status, timeoutMs] of [
  ["a cell past its time limit", "while True: pass\n", "timeout", 1500],
  [
    "a crash of the interpreter",
    "import ctypes\nctypes.string_at(2**32 - 16)\n",
    "worker-failed",
    60_000,
  ],
] as const) {
  const { restarts } = pkg;
  await run("lost", "r = 1\n");
  const ended = await run("lost", code, {}, { timeoutMs });
  const anew = await run("lost", "print('r' in globals())\n");
  expect(
    `after ${name} the session starts anew`,
    ended.status === status && anew.text === "False\n" && pkg.restarts > restarts,
    [ended, anew, pkg.restarts],
  );
}

process.exit((await close()) ? 0 : 1);
