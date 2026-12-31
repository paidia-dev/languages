/**
 * What the conformance kit does not ask of Rocq's packages, as a page's engine drives their
 * worker (`startPackage`): the one that runs in the browser, here under Node, and the one that
 * runs on a remote (languages/rocq-server), through a loopback remote (tests/remote.ts).
 *
 *   node languages/rocq/verify.ts <package-dir> [--remote] [--native <rocq>]
 *
 * Both answer alike: every example twice (a second run shows that runs do not affect each other:
 * its printed text equals `<name>.expected`, its status the manifest's, and one that is `ok` has
 * no problem); a proof's goals with their names, a tag in each and a name's detail; the goals where a
 * sentence begins, before and after the check; steps by sentences; the diagnostics of the whole document once Rocq checked it; a document with many
 * errors; texts beside one that makes every warning an error, also behind a plugin, while that one is checked
 * and once it is closed; a time limit; `psatz` without its solver (the browser's); and a `Search` with more output than a page is
 * sent. In the browser's also a Standard Library that cannot be downloaded, and then can. On the remote also
 * MathComp's `all_ssreflect`, and goals while it is loaded; a run and goals whose document changed; a sentence
 * without an end whose run is stopped or which is edited, also while another document is checked; and `psatz` with
 * a goal that it proves and one that takes too long. With `--native`, each example's messages are also those
 * that `rocq compile` prints.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { itemsToText, startPackage } from "@paidia/core/conformance";
import {
  type Diagnostic,
  ErrorCodes,
  type Goals,
  type Item,
  type Position,
} from "@paidia/protocol";
import { startRemote } from "../../tests/remote.ts";
import { GOALS_KIND } from "./render.ts";

/** A cold start of Rocq and its library on a loaded machine takes longer than a page allows. */
const PATIENCE = { timeoutMs: 300_000 };

const args = process.argv.slice(2);
const [dir] = args;
const native = args.includes("--native") ? args[args.indexOf("--native") + 1] : undefined;
if (!dir) throw new Error("usage: verify.ts <package-dir> [--remote] [--native <rocq>]");

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string): void {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

/** The position after `needle`'s first occurrence in `text`. */
function after(text: string, needle: string): Position {
  const offset = text.indexOf(needle);
  if (offset < 0) throw new Error(`no ${needle}`);
  const before = text.slice(0, offset + needle.length).split("\n");
  return { line: before.length - 1, character: (before.at(-1) ?? "").length };
}

const loopback = args.includes("--remote") ? await startRemote() : undefined;
const pkg = await startPackage(dir, {
  ...(loopback ? { remote: loopback.remote } : {}),
  roles: ["lsp", "outputs"],
  features: { checking: true },
  ...PATIENCE,
});

const produce = (uri: string, output: string, at?: Position, signal?: AbortSignal) =>
  pkg.produce(
    {
      output,
      textDocument: { uri },
      trigger: at ? "demand" : "run",
      ...(at ? { range: { start: at, end: at } } : {}),
    },
    { ...PATIENCE, ...(signal ? { signal } : {}) },
  );
const DIAGNOSTICS_KIND = "application/vnd.playground.diagnostics+json";
const goalsOf = (items: readonly Item[]) => items.find((i) => i.kind === GOALS_KIND);

/** What `rocq compile` prints for a file: its messages, without its warnings and errors. */
async function compiled(rocq: string, text: string): Promise<string> {
  const work = await mkdtemp(join(tmpdir(), "rocq-"));
  await writeFile(join(work, "main.v"), text);
  return new Promise((resolve) => {
    execFile(rocq, ["compile", "main.v"], { cwd: work }, (_, stdout) => resolve(stdout));
  });
}
/** Rocq breaks lines to a width: two prints are the same up to their white space. */
const words = (text: string) => text.split(/\s+/).join(" ").trim();

try {
  for (const e of pkg.manifest.examples) {
    const text = await readFile(join(dir, e.path), "utf8");
    const file = typeof e.expected === "string" ? e.expected : e.expected?.["run"];
    const expected = file ? await readFile(join(dir, file), "utf8") : "";
    const uri = pkg.open(text);
    let printed = "";
    for (const round of [1, 2]) {
      const result = await produce(uri, "run");
      printed = itemsToText(result.items.filter((i) => i.kind !== DIAGNOSTICS_KIND));
      const status = e.status ?? "ok";
      const problems = result.items.some((i) => i.kind === DIAGNOSTICS_KIND);
      expect(
        `${e.name} (run ${round})`,
        result.status === status &&
          itemsToText(result.items) === expected &&
          problems === (status === "error"),
        () => `status ${result.status}: ${JSON.stringify(result.items)}`,
      );
    }
    if (native !== undefined) {
      const said = await compiled(native, text);
      expect(
        `${e.name} (rocq compile)`,
        words(said) === words(printed),
        () => `rocq compile printed ${JSON.stringify(said)}`,
      );
    }
  }

  // --- Goals: their names, a tag in each, and a name's detail. --------------
  const proof = [
    "Definition twice (n : nat) : nat := n + n.",
    "",
    "Lemma both (n : nat) : twice n = n + n /\\ n = n.",
    "Proof.",
    "  refine (conj ?[left] ?[right]).",
    "  all: reflexivity.",
    "Qed.",
    "",
  ].join("\n");
  const uri = pkg.open(proof);
  const at = after(proof, "?[right]).");
  const goals = await produce(uri, "goals", at);
  const item = goalsOf(goals.items);
  const [left, right] = (item?.data as Goals | undefined)?.goals ?? [];
  expect(
    "goals: their names, hypotheses and conclusions",
    left?.name === "?left" &&
      right?.name === "?right" &&
      left.hypotheses.map((h) => `${h.names.join(" ")} : ${h.type.text}`).join() === "n : nat" &&
      left.conclusion.text === "twice n = n + n",
    () => JSON.stringify(goals.items),
  );
  const tag = left?.conclusion.tags?.find(
    (t) => left.conclusion.text.slice(t.from, t.to) === "twice",
  );
  const detail = (await pkg.request("playground/inspect", {
    output: "goals",
    textDocument: { uri },
    item: item?.id,
    tag: tag?.id ?? "",
  })) as { contents: string; definition?: { start: Position } };
  expect(
    "inspect: what a name is, and where the document defines it",
    /twice : nat -> nat/.test(detail.contents) && detail.definition?.start.line === 0,
    () => JSON.stringify({ tag, detail }),
  );
  const bound = "Goal forall k : nat, k = k.";
  const boundUri = pkg.open(bound);
  const asked = await produce(boundUri, "goals", after(bound, "k = k."));
  const [open] = (goalsOf(asked.items)?.data as Goals | undefined)?.goals ?? [];
  const named = open?.conclusion.tags?.find(
    (t) => open.conclusion.text.slice(t.from, t.to) === "k",
  );
  const said = await pkg.request("playground/inspect", {
    output: "goals",
    textDocument: { uri: boundUri },
    item: goalsOf(asked.items)?.id,
    tag: named?.id ?? "",
  });
  expect(
    "inspect: a variable that the goal binds",
    (said as { contents: string }).contents === "A variable bound in this goal.",
    () => JSON.stringify({ open, said }),
  );
  const done = await produce(uri, "goals", after(proof, "all: reflexivity."));
  expect("goals: a proof done says so", itemsToText(done.items) === "No goals.\n", () =>
    JSON.stringify(done.items),
  );

  // The goals are those after the last sentence that begins before the place, however far Rocq has checked.
  const close = "Goal True /\\ 1 = 1.\nsplit.\n{exact (* é𝔸 *) I. }reflexivity.\nQed.\n";
  const closeUri = pkg.open(close);
  const places = [
    { line: 0, character: 0 },
    { line: 1, character: 0 },
    after(close, "{"),
    after(close, "}"),
  ];
  const shown = async () => {
    const all = [];
    for (const place of places)
      all.push(itemsToText((await produce(closeUri, "goals", place)).items).trim());
    return all;
  };
  const early = await shown();
  await produce(closeUri, "run");
  const late = await shown();
  const wanted = ["No proof is open here.", "True /\\ 1 = 1", "True", "1 = 1"];
  expect(
    "goals: at the start of a sentence they are those before it",
    [early, late].every((all) => all.every((said, i) => said.split("\n").at(-1) === wanted[i])),
    () => JSON.stringify([early, late]),
  );

  // --- Steps are Rocq's sentences. -------------------------------------------
  const step = async (from: Position | undefined, to: unknown) =>
    (
      (await pkg.request("playground/step", {
        textDocument: { uri },
        ...(from ? { from } : {}),
        to,
      })) as { position: Position }
    ).position;
  const first = await step(undefined, "next");
  const place = await step(first, at);
  const back = await step(place, "previous");
  expect(
    "steps: a sentence on, to a place, and back",
    JSON.stringify([first, place, back]) ===
      JSON.stringify([after(proof, "n + n."), at, after(proof, "Proof.")]),
    () => JSON.stringify([first, place, back]),
  );

  // --- The diagnostics are the whole document's, once Rocq checked it. --------
  const parts = [
    "Definition early : nat := true.",
    ...Array.from({ length: 40 }, (_, i) => `Lemma l${i} (n : nat) : n = n. Proof. auto. Qed.`),
    "Definition late : nat := true.",
    "",
  ].join("\n");
  const partsUri = pkg.open(parts);
  const lines = (await pkg.diagnostics(partsUri, PATIENCE))
    .filter((d) => d.severity === 1)
    .map((d) => d.range.start.line)
    .sort((a, b) => a - b);
  expect(
    "checking: an early and a late error, and nothing left to check",
    lines.join() === "0,41" && !pkg.unchecked(partsUri),
    () => JSON.stringify({ lines, unchecked: pkg.unchecked(partsUri) }),
  );

  // --- Many errors, as in a file without its `Require`: the run is answered all the same. -----
  const missing = Array.from({ length: 200 }, (_, i) => `Check missing_${i}.`).join("\n");
  const wrong = await produce(pkg.open(`${missing}\n`), "run");
  const errors = wrong.items
    .filter((i) => i.kind === DIAGNOSTICS_KIND)
    .flatMap((i) => i.data as Diagnostic[])
    .filter((d) => d.severity === 1);
  expect(
    "many errors: a run at once has all of them",
    wrong.status === "error" && errors.length === 200,
    () => `status ${wrong.status}, ${errors.length} errors`,
  );

  // --- What a text sets does not reach the next ones: with every warning an error, coq-lsp could begin
  // none, and after a plugin not go back either. The first is still checked when the others are opened, or
  // closed by then. ---------------------------------------------------------------------------------
  const ltac2 = "From Ltac2 Require Import Ltac2.";
  const lemmas = Array.from(
    { length: 300 },
    (_, i) => `Lemma s${i} (n : nat) : n = n. Proof. reflexivity. Qed.`,
  );
  const same = "Theorem same : 1 = 1.\nProof. reflexivity. Qed.\nCheck same.\n";
  const reads = pkg.open(same);
  await produce(reads, "run");
  for (const [name, library, how] of [
    ["", "", "open"],
    [" behind Ltac2", ltac2, "open"],
    [" behind Ltac2, and closed", ltac2, "closed"],
    ...(loopback
      ? [[" behind MathComp", "From mathcomp Require Import all_ssreflect.", "open"] as const]
      : []),
  ] as const) {
    const strict = pkg.open([library, 'Set Warnings "+all".', ...lemmas].join("\n"));
    const first = produce(strict, "run");
    if (how === "closed") {
      await first;
      pkg.notify("textDocument/didClose", { textDocument: { uri: strict } });
    }
    const others = [
      first,
      produce(pkg.open("Theorem wrong : 1 = 2.\nProof. reflexivity. Qed.\n"), "run"),
      produce(pkg.open(same), "run"),
      pkg.produce(
        {
          output: "check",
          textDocument: { uri: pkg.open(same) },
          trigger: "run",
          tests: "Theorem same : 1 = 1. Admitted.\n",
        },
        PATIENCE,
      ),
    ];
    const given = (await Promise.all(others)).map(
      ({ status, items }) => `${status}: ${itemsToText(items).split("\n", 2).join(" ")}`,
    );
    // Its state is the last one again, where it is open.
    if (how === "open") await produce(strict, "goals", { line: 5, character: 0 });
    const goals = itemsToText((await produce(reads, "goals", after(same, "Proof."))).items);
    expect(
      `every warning an error${name}: the other texts have their own results`,
      (given[0]?.startsWith("ok: ") ?? false) &&
        (given[1]?.startsWith("error: 2:8 error: ") ?? false) &&
        given[2] === "ok: same      : 1 = 1" &&
        given[3] === "ok: ok same " &&
        goals.includes("1 = 1"),
      () => JSON.stringify([given, goals]),
    );
    if (how === "open") pkg.notify("textDocument/didClose", { textDocument: { uri: strict } });
  }

  // --- A run and goals whose document changed meanwhile say so. ---------------
  // The browser's coq-lsp hears of an edit only once it has checked the document.
  const slow = [
    "Fixpoint fib (n : nat) : nat :=",
    "  match n with O => 0 | S O => 1 | S (S m as k) => fib k + fib m end.",
    ...Array.from({ length: 400 }, () => "Eval compute in Nat.eqb (fib 17) 0."),
    "Lemma last (n : nat) : n = n.",
    "",
  ].join("\n");
  for (const output of loopback ? ["run", "goals"] : []) {
    const slowUri = pkg.open(slow);
    const answer = produce(
      slowUri,
      output,
      ...(output === "goals" ? [after(slow, "n = n.")] : []),
    ).then(
      (result) => JSON.stringify(result),
      (error: { code?: unknown }) => error.code,
    );
    await new Promise<void>((resolve) => {
      const stop = pkg.onNotification("textDocument/publishDiagnostics", (params) => {
        const { uri, diagnostics } = params as { uri: string; diagnostics: unknown[] };
        if (uri !== slowUri || diagnostics.length === 0) return;
        stop();
        resolve();
      });
    });
    pkg.open("Check nat.\n", { uri: slowUri });
    const said = await answer;
    expect(
      `${output}: its document changed meanwhile`,
      said === ErrorCodes.ContentModified,
      () => `${said}`,
    );
  }

  // --- A sentence that never ends, computed so that coq-lsp hears nothing: once its run is stopped or
  // it is edited, nothing goes on, and the next run answers. -----------------------------------
  const endless = [
    "Fixpoint loop (n m : nat) :=",
    "  match n with O => m | S k => loop k (loop k m) end.",
    "Check loop.",
    "Compute loop 40 0.",
    "Check 7.",
    "",
  ].join("\n");
  const ending = endless.replace("loop 40", "loop 2");
  // The seconds of processor time in which a new server has checked all documents again: it takes about five.
  const RESTARTED = 20;
  for (const how of loopback ? ["stopped", "edited"] : []) {
    const endlessUri = pkg.open(endless);
    const stopping = new AbortController();
    const answer = produce(endlessUri, "run", undefined, stopping.signal).then(
      () => "answered",
      () => "ended",
    );
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const computed = await loopback?.comesTo("compute");
    const rest = loopback?.comesTo("rest");
    if (how === "stopped") stopping.abort();
    else pkg.open(ending, { uri: endlessUri });
    const said = await answer;
    const rested = await rest;
    expect(
      `a sentence without an end, ${how}: nothing goes on`,
      said === "ended" && (computed ?? 60) < 60 && (rested ?? RESTARTED) < RESTARTED,
      () =>
        `${said}, computed: ${computed}, then used ${rested} s of processor time, not under ${RESTARTED}`,
    );
    if (how === "stopped") {
      const list = (await pkg.diagnostics(endlessUri, PATIENCE)) as Diagnostic[];
      expect(
        "a sentence without an end, stopped: the text says where the check stands",
        list.some((d) => d.range.start.line === 3 && d.message.startsWith("Stopped here.")),
        () => JSON.stringify(list),
      );
      pkg.open(ending, { uri: endlessUri });
    }
    const next = await produce(endlessUri, "run");
    expect(
      `a sentence without an end, ${how}: the next run answers`,
      next.status === "ok" && itemsToText(next.items).endsWith("7\n     : nat\n"),
      () => JSON.stringify(next),
    );
  }

  // --- A run that is stopped while it waits for another document's: that one goes on, and once Rocq
  // comes to the stopped one, it leaves it. ----------------------------------------------------
  if (loopback) {
    const busy = produce(pkg.open(endless.replace("loop 40", "loop 28")), "run");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const waitingUri = pkg.open(endless);
    const stopping = new AbortController();
    const waiting = produce(waitingUri, "run", undefined, stopping.signal).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 300));
    stopping.abort();
    await waiting;
    const { status, items } = await busy;
    expect(
      "a run is stopped while it waits for another: that one has its results",
      status === "ok" && itemsToText(items).endsWith("     = 0\n     : nat\n7\n     : nat\n"),
      () => `${status} ${itemsToText(items)}`,
    );
    const rested = await loopback.comesTo("rest");
    const list = (await pkg.diagnostics(waitingUri, PATIENCE)) as Diagnostic[];
    expect(
      "a run is stopped while it waits for another: its own text is not computed afterwards",
      rested < RESTARTED && list.some((d) => d.message.startsWith("Stopped here.")),
      () => `used ${rested} s of processor time after the other's results, ${JSON.stringify(list)}`,
    );
    pkg.notify("textDocument/didClose", { textDocument: { uri: waitingUri } });
  }

  // --- The line by which most books require MathComp, though it is deprecated since 2.5. ---------
  if (loopback) {
    const text = "From mathcomp Require Import all_ssreflect.\nCheck leqnn.\n";
    const { status, items } = await produce(pkg.open(text), "run");
    expect(
      "all_ssreflect is there",
      status === "ok" && itemsToText(items).startsWith("leqnn\n     : forall n : nat, n <= n\n"),
      () => `${status} ${JSON.stringify(items)}`,
    );
    const loading = pkg.open(`${text}Check addnC.\n`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const isLoading = pkg.unchecked(loading);
    const meanwhile = itemsToText((await produce(uri, "goals", after(proof, "?[right])."))).items);
    expect(
      "goals while another document loads MathComp: they are Rocq's",
      isLoading && meanwhile.includes("twice n = n + n"),
      () => `${isLoading} ${meanwhile}`,
    );
  }

  // --- The Standard Library does not come: the text that requires it says so, and others go on. Then it
  // is there, for a `Require` that begins a line of the first text that has one. ---------------------
  if (!loopback) {
    const copy = await mkdtemp(join(tmpdir(), "rocq-package-"));
    await mkdir(join(copy, "wasm-bin"));
    const link = (path: string) => symlink(resolve(dir, path), join(copy, path));
    const wasm = (await readdir(join(dir, "wasm-bin"))).map((name) => `wasm-bin/${name}`);
    const files = [...(await readdir(dir)).filter((name) => name !== "wasm-bin"), ...wasm];
    const isStdlib = (path: string) => path.startsWith("wasm-bin/stdlib.pack");
    for (const path of files.filter((path) => !isStdlib(path))) await link(path);
    const other = await startPackage(copy, {
      roles: ["lsp", "outputs"],
      features: { checking: true },
      ...PATIENCE,
    });
    try {
      const plain = other.open("Check 1.\n");
      const needs = other.open("(* c *)\nRequire Import Arith.\nCheck Nat.add_comm.\n");
      const says = (uri: string) =>
        other
          .produce({ output: "run", textDocument: { uri }, trigger: "run" }, PATIENCE)
          .then(({ items }) => itemsToText(items), String);
      const lost = await says(needs);
      const meanwhile = await says(plain);
      for (const path of files.filter(isStdlib)) await link(path);
      const found = await says(needs);
      expect(
        "the Standard Library: a run says that it did not come, others go on, and the next one asks again",
        lost.includes("The Standard Library could not be downloaded.") &&
          meanwhile === "1\n     : nat\n" &&
          found.startsWith("Nat.add_comm\n     : forall n m : nat, n + m = m + n\n"),
        () => JSON.stringify([lost, meanwhile, found]),
      );
    } finally {
      await other.close();
      await rm(copy, { recursive: true, force: true });
    }
  }

  // --- A time limit, which the browser's Rocq cannot keep: the command runs, with a warning. ------
  const limited = await produce(
    pkg.open("Timeout 5 Check 7.\nGoal True.\nProof. timeout 5 trivial. Qed.\n"),
    "run",
  );
  const warned = limited.items
    .filter((i) => i.kind === DIAGNOSTICS_KIND)
    .flatMap((i) => i.data as Diagnostic[]);
  expect(
    loopback ? "a time limit" : "a time limit: the command runs, and a warning says without it",
    itemsToText(limited.items).startsWith("7\n     : nat\n") &&
      warned.length === (loopback ? 0 : 2) &&
      warned.every((d) => d.severity === 2 && /imeout 5` sets no limit here/.test(d.message)),
    () => JSON.stringify(limited),
  );

  // --- `psatz` starts a solver, which only the remote's Rocq has; the check goes on without. ---
  const psatz = async (variables: string, goal: string, degree: number) => {
    const text = [
      "From Stdlib Require Import Reals Psatz.",
      "Open Scope R_scope.",
      `Goal forall ${variables} : R, ${goal}.`,
      `Proof. intros. psatz R ${degree}. Abort.`,
      "Check 7.",
      "",
    ].join("\n");
    const { items } = await produce(pkg.open(text), "run");
    const said = items
      .filter((i) => i.kind === DIAGNOSTICS_KIND)
      .flatMap((i) => i.data as Diagnostic[])
      .map((d) => d.message);
    const printed = items.filter((i) => i.kind !== DIAGNOSTICS_KIND);
    return JSON.stringify([itemsToText(printed), ...said]);
  };
  const proved = await psatz("x y", "2 * x * y <= x ^ 2 + y ^ 2", 2);
  const none = "psatz needs the solver CSDP, which is not here.";
  expect(
    loopback ? "psatz: the solver proves a goal" : "psatz: says that its solver is not here",
    proved === JSON.stringify(["7\n     : R\n", ...(loopback ? [] : [none])]),
    () => proved,
  );
  if (loopback) {
    // A false goal, so that it tries ever larger problems, on a fast machine too.
    const slowly = await psatz("a b c d", "a * b <= c * d", 100);
    expect(
      "psatz: says that its solver took too long",
      slowly ===
        JSON.stringify(["7\n     : R\n", "psatz found no proof in the time that its solver has."]),
      () => slowly,
    );
  }

  // --- Many messages: a part of them, and every other command's. ------------------------------
  // A run may have more than its diagnostics: what the browser's Rocq loads by itself fits.
  const long = [
    ...(loopback ? ["From mathcomp Require Import boot algebra."] : []),
    "Search _.",
    ...Array.from({ length: 60 }, (_, i) => `Check ${i}.`),
    "Definition late : nat := missing.",
    "",
  ].join("\n");
  let sent = 0;
  const stop = pkg.onNotification("textDocument/publishDiagnostics", (params) => {
    sent += Buffer.byteLength(JSON.stringify(params));
  });
  const started = performance.now();
  const longUri = pkg.open(long);
  const run = await produce(longUri, "run");
  const seconds = Math.ceil((performance.now() - started) / 1000);
  stop();
  const text = itemsToText(run.items);
  expect(
    "a long Search: a part of it, and all of the other commands",
    run.status === "error" &&
      /^\[\d+ more messages of this command not shown\]$/m.test(text) ===
        (loopback !== undefined) &&
      Array.from({ length: 60 }, (_, i) => `${i}\n     : nat\n`).every((t) => text.includes(t)) &&
      text.length < 1_000_000,
    () => `status ${run.status}, ${text.length} characters: ${text.slice(-500)}`,
  );
  // The last list may come a moment after the run, and coq-lsp is idle for moments while it checks:
  // on a busy machine the worker may then have said that nothing is left to check.
  let list: Diagnostic[] = [];
  const until = performance.now() + 30_000;
  do {
    if (list.length > 0) await new Promise((resolve) => setTimeout(resolve, 100));
    list = (await pkg.diagnostics(longUri, PATIENCE)) as Diagnostic[];
  } while (!list.some((d) => d.severity === 1) && performance.now() < until);
  expect(
    "a long Search: the diagnostics are a part too, with the error",
    list.some((d) => d.severity === 1) && Buffer.byteLength(JSON.stringify(list)) < 150_000,
    () => `${Buffer.byteLength(JSON.stringify(list))} bytes`,
  );
  expect(
    "a long Search: a page is sent less than 512 KiB a second",
    sent < 512 * 1024 * seconds,
    () => `${sent} bytes in ${seconds} s`,
  );
  console.log(`     ${sent} bytes of diagnostics in ${seconds} s`);
} finally {
  await pkg.close();
  await loopback?.close();
}
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
