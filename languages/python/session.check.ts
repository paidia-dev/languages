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
  // The second run waits for its turn when the first is stopped; the third is stopped as it waits,
  // before the first: each Stop is a message of its own, and the runs between them may be quick.
  const [stop, waiting] = [new AbortController(), new AbortController()];
  const onItems = () => {
    waiting.abort();
    stop.abort();
  };
  const both = await Promise.all([
    run("turn", `n = 1\n${WAITS}`, {}, { signal: stop.signal, onItems }),
    // With a signal of its own, or the host sends it before the first.
    run("turn", "print('second', state)\n", {}, { signal: new AbortController().signal }),
    run("turn", "state = 'never'\n", {}, { signal: waiting.signal }),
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
  // `__del__` runs at the program's end, and the unfinished generator's `finally` after it, for nobody.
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
    left.text === "ends\nfreed\n" && [cell, program, next].every((one) => one?.text === "mine\n"),
    [left, cell, program, next],
  );
}
for (const [name, session, leaves] of [
  ["a program", undefined, "T()\n"],
  ["a cell", "frees", "t = T()\ndel t\n"],
  // Each that is freed makes the next.
  ["one whose objects make others", undefined, "again = T\nT()\n"],
] as const) {
  const [left, other] = await Promise.all([
    run(
      session,
      `import time\nagain = None\nclass T:\n    def __init__(self): self.me = self\n    def __del__(self):\n        print('freed')\n        if again: again()\n${leaves}time.sleep(0.6)\n`,
    ),
    run(undefined, "import time\ntime.sleep(0.2)\nprint('other')\n"),
  ]);
  const next = await run(undefined, "print('next')\n");
  expect(
    `what ${name} left to be freed as it waits is not printed by a program that ends meanwhile, nor by the next`,
    other.text === "other\n" && left.text.startsWith("freed\n") && next.text === "next\n",
    [left, other, next],
  );
}
{
  // Much in memory: the collector may not run at each of the turns that these two take. They share a module.
  const turns = `import gc, time, string
class T:
    def __init__(self): self.me = self
    def __del__(self): print('freed')
held = [{} for _ in range(200_000)]
begun = gc.get_stats()[2]["collections"]
for _ in range(60): time.sleep(0.005)
print(gc.get_stats()[2]["collections"] - begun)
T()
string.left = True
time.sleep(0.6)
del string.left
`;
  const [many, other] = await Promise.all([
    run(undefined, turns),
    run(
      undefined,
      "import time, string\nwhile not hasattr(string, 'left'): time.sleep(0.005)\nprint('other')\n",
    ),
  ]);
  expect(
    "programs that take turns beside much in memory do not wait for the collector each time",
    Number.parseInt(many.text, 10) < 30,
    many,
  );
  expect("and none prints what the other left to be freed", other.text === "other\n", other);
}
{
  // Much in memory, and a run right after: the collector ran a moment ago, and has to again. Four times, as
  // Python sometimes collects by itself in between.
  const seen: string[] = [];
  for (let n = 0; n < 4; n++) {
    await run(
      "large",
      "class T:\n    def __init__(self): self.me = self\n    def __del__(self): print('forgotten')\nt = T()\nheld = [{} for _ in range(200_000)]\n",
    );
    await pkg.request("playground/reset", { session: "large" });
    const next = await run(
      undefined,
      "import gc\nclass T:\n    def __init__(self): self.me = self\n    def __del__(self): print('own')\ngc.collect()\nprint('next')\nT()\n",
    );
    seen.push(next.text);
  }
  expect(
    "a program that begins right after a large session was forgotten frees nothing of it, and shows its own",
    seen.every((text) => text === "next\nown\n"),
    seen,
  );
}
{
  // A module that stays loaded: it closes what it has as Python ends, which no program's end is.
  const stays = `import pathlib, sysconfig
pathlib.Path(sysconfig.get_paths()["purelib"], "stays_loaded.py").write_text('''
import atexit, weakref
state = {"handler": True, "finalizer": True}
class Kept: pass
kept = Kept()
atexit.register(state.update, handler=False)
weakref.finalize(kept, state.update, finalizer=False)
''')
`;
  await run(undefined, stays);
  const uses = "import stays_loaded\nprint(stays_loaded.state)\n";
  const seen = [];
  // With a file beside the code a module is loaded in another way.
  for (const files of [[], [{ name: "mine.py", text: "" }]])
    for (let n = 0; n < 2; n++) seen.push((await pkg.run(uses, { files })).stdout);
  const removes =
    'import os, sys, sysconfig\ndel sys.modules["stays_loaded"]\nos.unlink(sysconfig.get_paths()["purelib"] + "/stays_loaded.py")\n';
  await run(undefined, removes);
  expect(
    "what a module that stays loaded has for Python's end does not run at a program's",
    seen.every((text) => text === "{'handler': True, 'finalizer': True}\n"),
    seen,
  );
}
{
  // What a program sets up in `logging`, `warnings` and `gc`, which all programs share.
  const own =
    "import logging\nlog = logging.getLogger('app')\nlog.addHandler(logging.StreamHandler())\nlog.warning('own')\n";
  const basic = (given: string) =>
    `import logging\nlogging.basicConfig(${given})\nlogging.debug('low')\nlogging.warning('high')\n`;
  const captures = "import logging\nlogging.disable()\nlogging.captureWarnings(True)\n";
  const warns = "import warnings\nwarnings.warn('seen')\n";
  const runs: [string | undefined, string, string | RegExp][] = [
    [undefined, own, "own\n"],
    [undefined, own, "own\n"],
    [undefined, basic(""), "WARNING:root:high\n"],
    ["logs", basic("format='CELL %(message)s', level=logging.DEBUG"), "CELL low\nCELL high\n"],
    [undefined, basic("format='%(message)s!', level=logging.INFO, force=True"), "high!\n"],
    [undefined, captures, ""],
    ["others", basic(""), "WARNING:root:high\n"],
    ["logs", "logging.debug('next')\n", "CELL next\n"],
    [undefined, "import warnings\nwarnings.simplefilter('ignore')\nwarnings.warn('unseen')\n", ""],
    [undefined, warns, /UserWarning: seen\n/],
    ["logs", "import warnings\nwarnings.simplefilter('ignore')\n", ""],
    [undefined, warns, /UserWarning: seen\n/],
    ["logs", warns, ""],
    ["logs", "import gc\ngc.callbacks.append(lambda phase, info: print(phase))\n", /^/],
    [undefined, "import gc\ngc.collect()\nprint('fine')\n", "fine\n"],
  ];
  const seen = [];
  for (const [session, code, text] of runs) {
    const it = await run(session, code);
    if (typeof text === "string" ? it.text !== text : !text.test(it.text)) seen.push([code, it]);
  }
  expect(
    "what a program sets up in logging, warnings and gc is its own, and its session's",
    seen.length === 0,
    seen,
  );
}
{
  // What a library sets up as it is loaded, which happens once. The first program sets its loggers up before
  // that, as `before` does, which uses it only after others.
  const file = 'pathlib.Path(sysconfig.get_paths()["purelib"], "logs_loaded.py")';
  const library = `
import logging, warnings
log = logging.getLogger(__name__)
class Other:
    log = logging.getLogger("logs_other")
    log.addHandler(logging.NullHandler())
logging.addLevelName(5, "TRACE")
warnings.filterwarnings("ignore", "of the library")
warnings.filterwarnings("error", "in the end", append=True)
warnings.filterwarnings("ignore", "in the end", DeprecationWarning, append=True)
def warn(): warnings.warn("from the library")
`;
  await run(
    undefined,
    `import pathlib, sysconfig\n${file}.write_text(${JSON.stringify(library)})\n`,
  );
  const level =
    "import logging\nfor name in 'logs_loaded', 'logs_other': logging.getLogger(name).setLevel(logging.ERROR)\n";
  const uses = `import logging, warnings
import logs_loaded
logs_loaded.log.warning('logged')
logs_loaded.Other.log.critical('for no handler')
print(logging.getLogger('logs_loaded') is logs_loaded.log, logging.getLogger('logs_other') is logs_loaded.Other.log)
`;
  const more = `warnings.warn('of the library')
print(logging.getLevelName(5), [one[0] for one in warnings.filters if one[1] and one[1].match('in the end')])
print(warnings.filters[-1][0], warnings.filters[-2][0])
`;
  await run("before", level);
  const seen = [];
  for (const [session, code] of [
    [undefined, level + uses + more],
    [undefined, uses + more],
    ["before", uses],
  ] as const)
    seen.push((await run(session, code)).text);
  const both = "True True\n";
  const rest = "TRACE ['error', 'ignore']\nignore error\n";
  expect(
    "what a library sets up as it is loaded is there for every program, and nobody else's level",
    JSON.stringify(seen) === JSON.stringify([both + rest, `logged\n${both}${rest}`, both]),
    seen,
  );

  // The library's module notes that it has shown its warning.
  const warns = "import logs_loaded\nlogs_loaded.warn()\n";
  const shown = [];
  for (const [session, code] of [
    [undefined, warns],
    [undefined, warns],
    ["strict", `import warnings\nwarnings.simplefilter('error')\n${warns}`],
    [undefined, warns],
    ["strict", warns],
  ] as const) {
    const { status, text, diagnostics } = await run(session, code);
    shown.push(`${status} ${diagnostics.length} ${text.includes("UserWarning: from the library")}`);
  }
  const [told, failed] = ["ok 0 true", "error 1 true"];
  await run(
    undefined,
    `import pathlib, sys, sysconfig\ndel sys.modules["logs_loaded"]\n${file}.unlink()\n`,
  );
  expect(
    "a warning of a library is shown to each program as its own filters say",
    shown.join() === [told, told, failed, told, failed].join(),
    shown,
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

await cells(
  "sys.stdout and sys.stderr are Python's own",
  [
    [
      undefined,
      `import faulthandler, io, sys
print(sys.stdout.fileno(), sys.stderr.fileno(), sys.stdout.line_buffering, sys.stdout.name)
sys.stdout.buffer.write("é".encode()[:1])
sys.stdout.buffer.write("é\\n".encode()[1:])
faulthandler.enable()
own = io.TextIOWrapper(sys.stdout.buffer, "utf-8")
print("wrapped", file=own, flush=True)
sys.stdout = own
sys.__stdout__.reconfigure(errors="replace")
print("\\ud800", file=sys.__stdout__)
sys.stdout.close()
`,
    ],
  ],
  "1 2 False <stdout>\né\nwrapped\n?\n",
);
const strict = await run(undefined, "print('there')\nprint('\\ud800')\n");
expect(
  "and new in each program",
  strict.status === "error" &&
    strict.text.startsWith("there\n") &&
    strict.text.includes("UnicodeEncodeError"),
  strict,
);
// What a program does to its streams and to the descriptors below them ends with it.
const STREAMS =
  'import sys\nprint("on")\nprint("err", file=sys.stderr)\nprint("own", file=sys.__stdout__)\n';
const WRAPS =
  'import io, sys\nsys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")\n';
for (const [name, code, text, status] of [
  [
    "opens sys.stdout.fileno()",
    'import os, sys\nsys.stdout = os.fdopen(sys.stdout.fileno(), "w", 1)\nprint("x")\n',
    "x\n",
  ],
  ["opens 1", 'import os, sys\nsys.stdout = os.fdopen(1, "w", 1)\nprint("x")\n', "x\n"],
  ["opens 1 and closes it", 'with open(1, "w") as f: f.write("x\\n")\n', "x\n"],
  [
    "holds a file on 1 in a ring",
    'import os\nclass Ring: pass\nr = Ring()\nr.me, r.file = r, os.fdopen(1, "w")\n',
    "",
  ],
  ["closes 1 and 2", "import os\nos.close(1)\nos.close(2)\n", ""],
  [
    "puts a file over 1 and closes 2",
    'import os\nf = open("out.txt", "w")\nos.close(2)\nos.dup2(f.fileno(), 1)\nprint("x")\nassert open("out.txt").read() == "x\\n"\n',
    "",
  ],
  ["closes sys.__stdout__", "import sys\nsys.__stdout__.close()\n", ""],
  ["detaches sys.stdout", 'import sys\nsys.stdout.detach().write(b"x");\n', "x"],
  [
    "gives sys.stdout a write alone",
    'import sys\nclass Twice:\n    def write(self, text): sys.__stdout__.write(text * 2)\nsys.stdout = Twice()\nprint("x", end="")\n',
    "xx",
  ],
  ["wraps sys.stdout.buffer", `${WRAPS}print("é")\n`, "é\n"],
  [
    "wraps it, and waits",
    `${WRAPS}import asyncio\nprint("a")\nawait asyncio.sleep(0.01)\nprint("b")\n`,
    "a\nb\n",
  ],
  [
    "lets sys.stdout keep its text",
    'import sys\nsys.stdout.reconfigure(write_through=False)\nprint("x")\n',
    "x\n",
  ],
  [
    "wraps sys.stdout.buffer and fails",
    `${WRAPS}print("x")\n1 / 0\n`,
    /^x\nTraceback[\s\S]*\nZeroDivisionError: division by zero\n$/,
    3,
  ],
  [
    "closes sys.stderr and fails",
    "import sys\nsys.stderr.close()\n1 / 0\n",
    /^Traceback[\s\S]*\nZeroDivisionError: division by zero\n$/,
    2,
  ],
  [
    "has no sys.stderr and fails",
    "import sys\nsys.stderr = None\n1 / 0\n",
    /^Traceback[\s\S]*\nZeroDivisionError: division by zero\n$/,
    2,
  ],
  [
    "closes sys.stderr and exits with words",
    "import sys\nsys.stderr.close()\nsys.exit('words')\n",
    "words\n",
    -1,
  ],
] as [string, string, string | RegExp, number?][]) {
  const { restarts } = pkg;
  for (const session of [undefined, "streams"]) {
    const it = await run(session, code);
    const next = await run(session, STREAMS);
    expect(
      `a program that ${name} shows its text, and the next has streams of its own${session ? ", in a session" : ""}`,
      it.status === (status === undefined ? "ok" : "error") &&
        (typeof text === "string" ? it.text === text : text.test(it.text)) &&
        (status === undefined || status < 0
          ? it.diagnostics.length === 0
          : it.diagnostics[0]?.range.start.line === status) &&
        next.status === "ok" &&
        next.text === "on\nerr\nown\n" &&
        pkg.restarts === restarts,
      [it, next, pkg.restarts],
    );
  }
}
{
  // What Python does at its end: the handlers, the last one first, then what the names hold.
  const ends = `import atexit, io, logging, logging.handlers, os, sys, weakref
wrapped = io.TextIOWrapper(sys.stdout.buffer)
wrapped.write("wrapped\\n")
atexit.register(print, "first")
@atexit.register
def fails(): 1 / 0
atexit.register(lambda: os.write(1, b"last\\n"))
class Thing:
    def __del__(self): print("deleted", name, file=sys.stderr)
name = "thing"
thing = Thing()
thing.me = thing
weakref.finalize(thing, print, "finalized")
weakref.finalize(thing, print, "not at the end").atexit = False
kept = logging.handlers.MemoryHandler(9, target=logging.StreamHandler(sys.stdout))
logging.getLogger("ends").addHandler(kept)
logging.getLogger("ends").warning("logged")
print("body")
`;
  const ended = `body
last
Exception ignored in atexit callback <function fails>:
Traceback (most recent call last):
  File "main.py", line 6, in fails
    def fails(): 1 / 0
                 ~~^~~
ZeroDivisionError: division by zero
first
finalized
logged
`;
  // The collector chooses which of the last two comes first.
  const last = ["deleted thing\n", "wrapped\n"];
  // The second program finds `logging` and `weakref` as the first one left them.
  for (const [how, exit, said] of [
    ["ends", "", ""],
    ["exits with 3", "sys.exit(3)\n", "The program ended with exit status 3.\n"],
  ] as const) {
    const it = await run(undefined, ends + exit);
    const text = it.text.replace(/ at 0x\w+/, "");
    const next = await run(undefined, "");
    expect(
      `a program that ${how} runs its handlers and frees its names, and shows what they print`,
      [last, last.toReversed()].some((l) => text === ended + l.join("") + said) &&
        it.status === (exit ? "error" : "ok") &&
        next.text === "",
      [it, next],
    );
  }
  const cell = await run("ends", `${ends}thing\n`);
  expect("a cell does not", /^body\n<.*Thing object at \w+>\n$/.test(cell.text), cell);
  const waits =
    'import atexit, time\natexit.register(print, "never")\n@atexit.register\ndef f():\n    print("waits")\n    time.sleep(1000)\n';
  const { restarts } = pkg;
  const [one, two] = [await stopped(undefined, waits), await run(undefined, "print('on')\n")];
  expect(
    "nor does a program that is stopped at its end go on with it",
    one.status === "AbortError" && two.text === "on\n" && pkg.restarts === restarts,
    [one, two, pkg.restarts],
  );
}
{
  // Each of the last two changes 1 while the first waits, and waits itself while the first prints.
  const [waits, over, closes] = await Promise.all([
    run(
      undefined,
      "import asyncio\nfor i in range(8):\n    print(i)\n    await asyncio.sleep(0.03)\n",
    ),
    run(
      undefined,
      'import asyncio, os\nf = open("out.txt", "w")\nmine = os.dup(1)\nos.dup2(f.fileno(), 1)\nfor i in range(4):\n    print(i)\n    await asyncio.sleep(0.03)\nos.dup2(mine, 1)\nprint(open("out.txt").read().split())\n',
    ),
    run(
      undefined,
      "import asyncio, os\nos.close(1)\nawait asyncio.sleep(0.05)\ntry: print(1)\nexcept OSError: os.write(2, b'closed')\n",
    ),
  ]);
  expect(
    "what a program that waits did to the descriptor 1 is its own",
    waits.text === "0\n1\n2\n3\n4\n5\n6\n7\n" &&
      over.text === "['0', '1', '2', '3']\n" &&
      closes.text === "closed",
    [waits, over, closes],
  );
}
{
  // The file that the session holds closes 1 as the session is forgotten, which is in the middle of the other.
  await run("holds", 'import os\nf = os.fdopen(1, "w")\n');
  const waits = run(undefined, "import asyncio\nawait asyncio.sleep(0.2)\nprint('on')\n");
  await new Promise((resolve) => setTimeout(resolve, 100));
  await pkg.request("playground/reset", { session: "holds" });
  const on = await waits;
  expect("nor does a session that is forgotten close it for another", on.text === "on\n", on);
}
await cells(
  "zoneinfo knows the time zones",
  [
    [
      undefined,
      `from datetime import datetime
from zoneinfo import ZoneInfo
print(datetime(2026, 7, 1, 12, tzinfo=ZoneInfo("Asia/Tokyo")))
`,
    ],
  ],
  "2026-07-01 12:00:00+09:00\n",
);

// The browser's stack ends before CPython's own count of nested calls does.
for (const [name, code] of [
  ["a value", "x = []\nfor _ in range(100_000): x = [x]\nrepr(x)\n"],
  ["JSON", "import json\njson.loads('[' * 100_000 + ']' * 100_000)\n"],
] as const) {
  const uri = pkg.open(code, { uri: "playground:///check/deep.py" });
  const said = await pkg
    .produce({ output: "run", textDocument: { uri }, trigger: "run" }, { timeoutMs: 60_000 })
    .then(() => "", String);
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const anew = await run(undefined, "print('on')\n");
  expect(
    `${name} nested too deeply says so, and Python goes on`,
    said.includes("RecursionError: the program's calls or values are nested deeper") &&
      !said.includes("wasm") &&
      anew.text === "on\n",
    [said, anew],
  );
}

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
