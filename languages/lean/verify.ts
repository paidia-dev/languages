/**
 * The Lean package's own checks, through a loopback remote (tests/remote.ts), as a page's engine
 * drives its worker (`startPackage`):
 *
 *   node languages/lean/verify.ts <package-dir> --pids <limit>    (lean-examples)
 *   node languages/lean/verify.ts <package-dir> --native <lean>   (lean-native)
 *
 * The first form runs every example twice (a second run shows that runs do not affect each other:
 * its printed text equals `<name>.expected`, its status the manifest's), the goals of a proof with
 * a tag in each and a tag's detail, the diagnostics of a document Lean checks in parts, an output
 * longer than a remote's largest message, many outputs, a run whose document changes, a program
 * that reads its input and arguments, whose `main` stands behind or in something, that prints much, ends by
 * itself or overflows its stack, a run that is
 * stopped, a missing library, and how long an answer takes; and that a page's ten documents and a run
 * take three quarters at most of the processes and threads that the package's jail allows. The second is the oracle
 * every build of Lean the package runs must match: each example's messages from `lean --json`, and
 * `main`'s output from `lean --run`, equal the package's.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import {
  type Diagnostic,
  ErrorCodes,
  type Goals,
  type Item,
  type Position,
  type ProduceParams,
} from "@paidia/protocol";
import { startRemote } from "../../tests/remote.ts";

const run = promisify(execFile);
const GOALS = "application/vnd.playground.goals+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";
/** A cold start of Lean on a loaded machine takes longer than a page's limit allows. */
const PATIENCE = { timeoutMs: 300_000 };

const args = process.argv.slice(2);
const [dir] = args;
const native = args.includes("--native") ? args[args.indexOf("--native") + 1] : undefined;
const pids = args.includes("--pids") ? Number(args[args.indexOf("--pids") + 1]) : undefined;
if (!dir || (pids === undefined && native === undefined))
  throw new Error("usage: verify.ts <package-dir> (--pids <limit> | --native <lean>)");

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string): void {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

/** Each diagnostic as `line:column severity: message`, lines from 1 and columns from 0. */
const problems = (items: readonly Item[]) =>
  items
    .filter((i) => i.kind === DIAGNOSTICS)
    .flatMap((i) => i.data as Diagnostic[])
    .map(
      (d) =>
        `${d.range.start.line + 1}:${d.range.start.character} ${["", "error", "warning"][d.severity ?? 1]}: ${d.message}`,
    );

/** The position of `needle`'s first occurrence in `text`, plus `shift` characters. */
function at(text: string, needle: string, shift = 0): Position {
  const offset = text.indexOf(needle);
  if (offset < 0) throw new Error(`no ${needle}`);
  const before = text.slice(0, offset + shift).split("\n");
  return { line: before.length - 1, character: (before.at(-1) ?? "").length };
}

const loopback = await startRemote();
const pkg = await startPackage(dir, {
  remote: loopback.remote,
  roles: ["lsp", "outputs"],
  features: { checking: true },
  ...PATIENCE,
});

type Extra = Partial<Pick<ProduceParams, "stdin" | "argv">>;
const produceRun = (uri: string, extra: Extra = {}, signal?: AbortSignal, text?: string) =>
  pkg.produce(
    {
      output: "run",
      textDocument: { uri, ...(text ? { text, firstLine: 0 } : {}) },
      trigger: "run",
      ...extra,
    },
    { ...PATIENCE, ...(signal ? { signal } : {}) },
  );
const produceGoals = (uri: string, position: Position) =>
  pkg.produce(
    {
      output: "goals",
      textDocument: { uri },
      trigger: "demand",
      range: { start: position, end: position },
    },
    PATIENCE,
  );
const goalsOf = (items: readonly Item[]) => items.find((i) => i.kind === GOALS);

const pathOf = (file: string | { path: string }) => (typeof file === "string" ? file : file.path);
const examples = await Promise.all(
  pkg.manifest.examples.map(async (e) => {
    const file = typeof e.expected === "string" ? e.expected : e.expected?.["run"];
    return {
      ...e,
      text: await readFile(join(dir, e.path), "utf8"),
      expected: file ? await readFile(join(dir, file), "utf8") : undefined,
      given: {
        ...(e.stdin === undefined
          ? {}
          : { stdin: await readFile(join(dir, pathOf(e.stdin)), "utf8") }),
        ...(e.argv === undefined ? {} : { argv: e.argv }),
      },
    };
  }),
);

/** What the package does that the kit does not ask. */
async function checkBehaviour(): Promise<void> {
  // --- The examples, twice. ----------------------------------------------
  for (const e of examples) {
    const uri = pkg.open(e.text);
    for (const round of [1, 2]) {
      const result = await produceRun(uri, e.given);
      expect(
        `${e.name} (run ${round})`,
        result.status === (e.status ?? "ok") &&
          (e.expected === undefined || itemsToText(result.items) === e.expected),
        () => `status ${result.status}, printed ${JSON.stringify(itemsToText(result.items))}`,
      );
    }
  }

  // --- Goals with tags, and a tag's detail. --------------------------------
  const proof = [
    "def double (n : Nat) : Nat := n + n",
    "",
    "theorem double_add (a b : Nat) : double (a + b) = double a + double b := by",
    "  unfold double",
    "  omega",
    "",
  ].join("\n");
  const uri = pkg.open(proof);
  const position = at(proof, "unfold");
  const goals = await produceGoals(uri, position);
  const item = goalsOf(goals.items);
  const goal = (item?.data as Goals | undefined)?.goals[0];
  expect(
    "goals: the hypotheses and the conclusion, with tags",
    item?.id === `goals@${position.line}:${position.character}` &&
      goal?.hypotheses.map((h) => h.names.join(" ")).join(",") === "a b" &&
      goal.conclusion.text === "double (a + b) = double a + double b" &&
      (goal.conclusion.tags?.length ?? 0) > 0,
    () => JSON.stringify(goals.items),
  );
  // The tag of `double a`: its detail is its type, and its function is defined here.
  const conclusion = goal?.conclusion;
  const from = conclusion?.text.indexOf("double a +") ?? -1;
  const tag = conclusion?.tags?.find((t) => t.from === from && t.to === from + "double a".length);
  const inspect = async (tagId: string) =>
    (await pkg.request("playground/inspect", {
      output: "goals",
      textDocument: { uri },
      item: item?.id,
      tag: tagId,
    })) as { contents: string; definition?: { start: { line: number } } };
  const detail = tag ? await inspect(tag.id) : undefined;
  expect(
    "inspect: a name's type and where the document defines it",
    detail?.contents.includes("double a : Nat") === true && detail.definition?.start.line === 0,
    () => JSON.stringify({ tag, detail, tags: conclusion?.tags }),
  );
  const unknown = await inspect("9.999");
  expect("inspect: a tag this worker did not make says nothing", unknown.contents === "", () =>
    JSON.stringify(unknown),
  );
  const done = await produceGoals(uri, at(proof, "omega", 5));
  expect("goals: a proof done says so", itemsToText(done.items) === "No goals\n", () =>
    JSON.stringify(done.items),
  );

  // --- What Lean still checks holds the diagnostics back until it is done. --
  const parts = [
    "example : 1 = 2 := rfl",
    "#eval show IO Unit from IO.sleep 1500",
    "example : 3 = 4 := rfl",
    "",
  ].join("\n");
  const partsUri = pkg.open(parts);
  const lines = (await pkg.diagnostics(partsUri, PATIENCE))
    .filter((d) => d.severity === 1)
    .map((d) => d.range.start.line);
  expect(
    "checking: the diagnostics are those of the whole document",
    lines.includes(0) && lines.includes(2) && !pkg.unchecked(partsUri),
    () => JSON.stringify({ lines, unchecked: pkg.unchecked(partsUri) }),
  );

  // --- An output longer than a remote's largest message: its start, and all of the others'. ---
  const long = await produceRun(
    pkg.open("#eval IO.println (String.ofList (List.replicate 5000000 'a'))\n#eval 6 * 7\n"),
  );
  const printed = itemsToText(long.items);
  expect(
    "a long output: its start, and the next command's",
    long.status === "ok" && /^a+\[\d+ more characters not shown\]\n42\n$/.test(printed),
    () => `status ${long.status}, ${printed.length} characters: ${printed.slice(-200)}`,
  );

  // --- Many outputs, of which Lean says all again after each: a page hears a few of the lists. ---
  const numbers = Array.from({ length: 400 }, (_, i) => i * 2);
  const many = numbers.map((_, i) => `#eval ${i} * 2`).join("\n");
  const answers = numbers.map((n) => `${n}\n`).join("");
  // A long one first, of characters that take one, three and six bytes in JSON.
  for (const [name, character] of [
    ["many outputs", ""],
    ["a long output and many more", "a"],
    ["a long output of lines drawn, and many more", "\u2500"],
    ["a long output of control characters, and many more", "\\x1b"],
  ] as const) {
    const head =
      character === ""
        ? ""
        : `#eval IO.println (String.ofList (List.replicate 150000 '${character}'))\n`;
    let sent = 0;
    const stop = pkg.onNotification("textDocument/publishDiagnostics", (params) => {
      sent += Buffer.byteLength(JSON.stringify(params));
    });
    const started = performance.now();
    const manyUri = pkg.open(`${head}${many}\n`);
    const result = await produceRun(manyUri);
    const said = itemsToText(result.items);
    expect(
      `${name}: every one is printed`,
      result.status === "ok" &&
        said.endsWith(answers) &&
        (head === "" ? /^$/ : /^(.)\1+(\[\d+ more characters not shown\])?\n?$/).test(
          said.slice(0, said.length - answers.length),
        ),
      () => `status ${result.status}, ${said.length} characters: ${said.slice(-200)}`,
    );
    const list = await pkg.diagnostics(manyUri, PATIENCE);
    expect(
      `${name}: the last diagnostics are of the whole document`,
      list.some((d) => d.range.start.line === numbers.length - (head === "" ? 1 : 0)),
      () => JSON.stringify(list.slice(-3)),
    );
    stop();
    const seconds = Math.ceil((performance.now() - started) / 1000);
    expect(
      `${name}: a page is sent less than 512 KiB a second`,
      sent < 512 * 1024 * seconds,
      () => `${sent} bytes in ${seconds} s`,
    );
  }

  // --- A run whose document changes meanwhile never answers with the new text's output. ---
  const slow = "#eval show IO Unit from IO.sleep 6000\n";
  for (const [name, own, text] of [
    ["a run", `${slow}#eval 1 + 1\n`, undefined],
    ["a run of another text", "#eval 1 + 1\n", slow],
  ] as const) {
    // At once, and when Lean is at the slow command.
    for (const wait of [0, 3000]) {
      const changed = pkg.open(own);
      const answer = produceRun(changed, {}, undefined, text).then(
        (result) => JSON.stringify(result),
        (error: { code?: unknown }) => error.code,
      );
      await new Promise((r) => setTimeout(r, wait));
      pkg.open("#eval 5\n", { uri: changed });
      const said = await answer;
      expect(
        `${name}: its document changed after ${wait} ms`,
        said === ErrorCodes.ContentModified,
        () => String(said),
      );
      expect(
        `${name}: the next one is of the new text`,
        itemsToText((await produceRun(changed)).items) === "5\n",
        () => "",
      );
    }
  }

  // --- Input and arguments; the next run sees neither. ----------------------
  const inputUri = pkg.open(
    [
      "def main (args : List String) : IO Unit := do",
      "  let line := (← (← IO.getStdin).getLine).trimAscii.toString",
      '  IO.println s!"Hello, {if line.isEmpty then "world" else line}!"',
      '  IO.println s!"Arguments: {args}"',
      "",
    ].join("\n"),
  );
  const given = await produceRun(inputUri, { stdin: "Ada\n", argv: ["x", "y z"] });
  expect(
    "input: main reads its input and arguments",
    given.status === "ok" && itemsToText(given.items) === "Hello, Ada!\nArguments: [x, y z]\n",
    () => JSON.stringify(given),
  );
  const none = await produceRun(inputUri);
  expect(
    "input: the next run sees none of it",
    itemsToText(none.items) === "Hello, world!\nArguments: []\n",
    () => JSON.stringify(none),
  );
  const exited = await produceRun(
    pkg.open('def main : IO UInt32 := do\n  IO.println "bye"\n  return 3\n'),
  );
  expect(
    "input: an exit code other than 0 is an error",
    exited.status === "error" &&
      itemsToText(exited.items) === "bye\n4:1 error: The program ended with exit status 3.\n",
    () => JSON.stringify(exited),
  );

  await checkMain();
  await checkEnds();
  await checkStop();

  // --- What there is not. ----------------------------------------------------
  const mathlib = await produceRun(pkg.open("import Mathlib\n"));
  expect(
    "a missing library: what there is, and no place where Lean looked",
    problems(mathlib.items).join() ===
      "1:0 error: unknown module Mathlib. This playground has Lean's own Init, Std and Lean, and no other library.",
    () => JSON.stringify(mathlib),
  );

  // --- How long an answer takes, of a document that is there. -------------------
  const hello = pkg.open("");
  // Lean's server waits 200 ms before each report, unless it is told not to (`reportDelayMs`): every answer
  // would take that, also the quickest, which a busy machine delays least.
  let quickest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 40; i++) {
    pkg.open(`#eval "hello ${i}"\n`, { uri: hello });
    const started = performance.now();
    await produceRun(hello);
    quickest = Math.min(quickest, performance.now() - started);
  }
  expect("an answer comes without a wait of Lean's", quickest < 100, () => `${quickest} ms`);
}

/** Where a `main` stands does not matter, as for `lean --run`; that of a namespace is none. */
async function checkMain(): Promise<void> {
  const MAIN = 'main : IO Unit := IO.println "ran"\n';
  for (const [name, code, said] of [
    ["behind `in`", `set_option maxHeartbeats 0 in\nopen Nat in\ndef ${MAIN}`, "ran\n"],
    ["in a mutual block", `mutual\ndef f : IO Unit := pure ()\ndef ${MAIN}end\n`, "ran\n"],
    ["from a namespace", `namespace N\ndef _root_.${MAIN}end N\n`, "ran\n"],
    ["in a section", `noncomputable section\ndef ${MAIN}end\n`, "ran\n"],
    ["of a namespace", `namespace N\nopen Nat in\ndef ${MAIN}end N\n#eval N.main\n`, "ran\n"],
    ["in a comment", `/- def ${MAIN}-/\n#eval 1\n`, "1\n"],
  ] as const) {
    const ran = await produceRun(pkg.open(code));
    expect(`a main ${name}`, ran.status === "ok" && itemsToText(ran.items) === said, () =>
      JSON.stringify(ran),
    );
  }
}

/** Programs that end by themselves: what they printed stays, and Lean's server goes on. */
async function checkEnds(): Promise<void> {
  const PRINTS = 'def main : IO Unit := do\n  IO.println "start"\n  ';
  const DEEP = "partial def deep (n : Nat) : Nat := 1 + deep (n + 1)\n";
  for (const [name, code, status, said] of [
    ["exit 0", `${PRINTS}IO.Process.exit 0\n`, "ok", "start\n"],
    [
      "exit 3",
      `${PRINTS}IO.Process.exit 3\n`,
      "error",
      "start\n4:1 error: The program ended with exit status 3.\n",
    ],
    [
      "an error that is not caught",
      `${PRINTS}throw (IO.userError "bad")\n`,
      "error",
      "start\nuncaught exception: bad\n4:1 error: The program ended with exit status 1.\n",
    ],
    [
      "main calls itself for ever",
      `${DEEP}${PRINTS}IO.println s!"{deep 0}"\n`,
      "error",
      "start\n5:1 error: Stack overflow: the program calls itself too deeply.\n",
    ],
    [
      "an #eval calls itself for ever",
      `${DEEP}#eval "start"\n#eval deep 0\n#eval "after"\n`,
      "error",
      '"start"\n3:1 error: This command ended Lean\'s process, most likely by a stack overflow. Lean has not checked the text after it.\n',
    ],
    ["a panic", `${PRINTS}IO.println (#[1][7]!)\n`, "ok", "Error: index out of bounds\nstart\n0\n"],
  ] as const) {
    const ended = await produceRun(pkg.open(code));
    const text = itemsToText(ended.items);
    expect(
      `a program that ends: ${name}`,
      ended.status === status && text === said,
      () => `${ended.status} ${JSON.stringify(text.slice(0, 600))}`,
    );
    const next = itemsToText((await produceRun(pkg.open("#eval 1 + 1\n"))).items);
    expect(`a run after it: ${name}`, next === "2\n", () => next);
  }
  const lines = await produceRun(
    pkg.open("def main : IO Unit := do\n  for i in [0:100000] do IO.println i\n"),
  );
  const printed = itemsToText(lines.items);
  expect(
    "a program that prints much: its start, and how much more there was",
    lines.status === "ok" && /^0\n1\n[\s\S]*\n\[\d+ more characters not shown\]\n$/.test(printed),
    () => `${lines.status} ${printed.slice(-200)}`,
  );
}

/** Nothing of a run goes on once it is stopped or its command is edited, whatever Lean is at. */
async function checkStop(): Promise<void> {
  const SPIN = "partial def spin (n : Nat) : IO Unit := spin (n + 1)\n";
  const MAIN =
    'def main : IO Unit := do\n  IO.println "before"\n  (← IO.getStdout).flush\n  spin 0\n';
  const PROOF = "theorem t (p : Prop) (h : p) : p := by\n  exact h\n";
  const EVAL = `#eval "before"\n${SPIN}open Nat in\n#eval spin 0\n#eval "after"\n${PROOF}`;
  const CHILD = [
    "def spin (_ : Nat) : IO Unit := do",
    '  let child ← IO.Process.spawn { cmd := "/bin/sh", args := #["-c", "while :; do :; done"] }',
    "  discard child.wait",
    "",
  ].join("\n");
  for (const [name, code, how] of [
    ["main", SPIN + MAIN, "stopped"],
    ["a program that main starts", CHILD + MAIN, "stopped"],
    ["an #eval", EVAL, "stopped"],
    ["an #eval", EVAL, "edited"],
  ] as const) {
    const mended = code.replace(/spin 0\n/, "pure ()\n");
    const uri = pkg.open(code);
    const stop = new AbortController();
    // What `main` printed is the run's, what an `#eval` printed is a message of the document.
    let begin = () => {};
    const begun = new Promise<void>((resolve) => {
      begin = resolve;
    });
    const hear = (said: unknown) => {
      if (JSON.stringify(said).includes("before")) begin();
    };
    const deaf = pkg.onNotification("textDocument/publishDiagnostics", (params) => {
      if ((params as { uri: string }).uri === uri) hear(params);
    });
    const run = pkg
      .produce(
        { output: "run", textDocument: { uri }, trigger: "run" },
        { ...PATIENCE, signal: stop.signal, onItems: hear },
      )
      .then(
        () => "answered",
        (error: unknown) => (error as Error).name,
      );
    await Promise.race([begun, run]);
    deaf();
    const computed = await loopback.comesTo("compute");
    const rest = loopback.comesTo("rest");
    if (how === "stopped") stop.abort();
    else pkg.open(mended, { uri });
    const why = await run;
    const rested = await rest;
    expect(
      `${name} without an end, ${how}: nothing goes on`,
      why !== "answered" && computed < 60 && rested < 15,
      () =>
        `${why}, computed: ${computed < 60}, then used ${rested} s of processor time, not under 15`,
    );
    if (code === EVAL && how === "stopped") {
      const goals = await produceGoals(uri, at(code, "exact h")).then(
        ({ items }) => itemsToText(items),
        (error: unknown) => (error as Error).message,
      );
      expect(
        "goals after the place of a Stop: the check did not come there",
        goals.includes("The check was stopped before this place."),
        () => goals,
      );
    }
    pkg.open(mended, { uri });
    const next = await produceRun(uri);
    expect(
      `${name}, ${how} and mended: it runs`,
      next.status === "ok" &&
        itemsToText(next.items) === (code === EVAL ? '"before"\n"after"\n' : "before\n"),
      () => JSON.stringify(next),
    );
  }
}

/** Native Lean's messages and output, by the program `lean`, equal the package's. */
async function checkNative(lean: string): Promise<void> {
  for (const e of examples) {
    const json = await run(lean, ["--json", e.path], { cwd: dir }).catch(
      (error: { stdout: string }) => ({ stdout: error.stdout }),
    );
    const messages = json.stdout
      .split("\n")
      .filter((l) => l !== "")
      .map(
        (l) =>
          JSON.parse(l) as {
            severity: string;
            pos: { line: number; column: number };
            data: string;
          },
      )
      .sort((a, b) => a.pos.line - b.pos.line || a.pos.column - b.pos.column);
    let text = messages
      .filter((m) => m.severity === "information")
      .map((m) => (m.data.endsWith("\n") ? m.data : `${m.data}\n`))
      .join("");
    const wanted = messages
      .filter((m) => m.severity !== "information")
      .map((m) => `${m.pos.line}:${m.pos.column} ${m.severity}: ${m.data}`);
    const extra: { stdin?: string; argv?: string[] } = {};
    if (/^def main\b/m.test(e.text) && wanted.length === 0) {
      extra.stdin = "Ada\n";
      extra.argv = ["x", "y z"];
      const child = execFile(lean, ["--run", e.path, ...extra.argv], { cwd: dir });
      child.stdin?.end(extra.stdin);
      let out = "";
      child.stdout?.on("data", (c: string) => {
        out += c;
      });
      await new Promise((r) => child.on("close", r));
      text += out;
    }
    const got = await produceRun(pkg.open(e.text), extra);
    const printed = itemsToText(got.items.filter((i) => i.kind !== DIAGNOSTICS));
    expect(
      `native: ${e.name}`,
      printed === text && problems(got.items).join("\n") === wanted.join("\n"),
      () =>
        `lean printed ${JSON.stringify(text)}, the package ${JSON.stringify(printed)}\n` +
        `lean said ${JSON.stringify(wanted)}, the package ${JSON.stringify(problems(got.items))}`,
    );
  }
}

/** Whether a page's documents fit the jail (`limit`): Lean starts a process with threads for each. */
async function checkRoom(limit: number): Promise<void> {
  let peak = 0;
  let open = true;
  const watched = (async () => {
    while (open) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      peak = Math.max(peak, await loopback.threads());
    }
  })();
  const uris = Array.from({ length: 10 }, (_, i) =>
    pkg.open(`def main : IO Unit := pure ()\n#eval ${i}\n`),
  );
  for (const uri of uris) await pkg.diagnostics(uri, PATIENCE);
  await produceRun(uris[0] as string);
  open = false;
  await watched;
  for (const uri of uris) pkg.notify("textDocument/didClose", { textDocument: { uri } });
  console.log(`ten documents and a run took ${peak} processes and threads`);
  expect(
    "a jail has room for a page's documents",
    peak > 100 && peak <= 0.75 * limit,
    () => `${peak} of ${limit}: more than three quarters of the package's limit \`pids\``,
  );
}

try {
  if (pids !== undefined) await checkRoom(pids);
  await (native === undefined ? checkBehaviour() : checkNative(native));
} finally {
  await pkg.close();
  await loopback.close();
}
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
