/**
 * The Abella package's worker: the prover (./engine.ts) behind the host's messages.
 *
 * It serves `lsp` and `outputs` both, from one checked text per document (./checked.ts): the
 * problems as you type, the goals at the cursor, the run and the list of theorems all read the
 * same states, and none is worked out twice.
 *
 * Every state is a value, so that two documents, or two runs, cannot mix. The prover works one
 * command at a time, and the worker takes its messages between two of them. While you type a
 * command has a few seconds; what needs more is checked on Run.
 *
 * Files: the page's own beside the code, and the specifications of Abella's examples
 * (`Specification "stlc-weak-norm".`), which the page's come before. The host gives the page's
 * files with an output's request only, so the editor's side knows them from the last one.
 */
import type { Item, Position } from "@paidia/protocol";
import {
  type CompletionItem,
  type Diagnostic,
  type Document,
  type ProduceContext,
  serve,
} from "@paidia/worker";
import { type Checked, Documents, type File } from "./checked.ts";
import { Engine, type Outcome } from "./engine.ts";
import { boundIn, COMMANDS, illegalAt, nameAt, namesOf, TACTICS, WORDS } from "./names.ts";
import { OUTPUTS } from "./outputs.ts";
import { START, stepTarget } from "./positions.ts";
import {
  CODE_KIND,
  DIAGNOSTICS_KIND,
  described,
  fenced,
  goalsItems,
  heard,
  inGoal,
  lineName,
  type Problem,
  parseGoalsId,
  parseTagId,
  printedText,
  TABLE_KIND,
} from "./render.ts";

const scope = globalThis as unknown as {
  playground: { starting(promise: Promise<unknown>): void };
  fetch(path: string): Promise<Response>;
  postMessage(message: string): void;
};

/** The time one command may take, in ms: while the reader types, for the goals, and on Run. */
const TYPING = 3000;
const ASKED = 15_000;
const RUN = 50_000;

/** How often a run sends what it has, in ms. */
const FLUSH = 40;

const engine = new Engine();
const documents = new Documents(engine);
/** Abella's own specifications, by name. */
let specifications: Record<string, { sig: string; mod: string }> = {};

scope.playground.starting(
  Promise.all([
    engine.restart(),
    scope.fetch("specifications.json").then(async (response) => {
      specifications = (await response.json()) as typeof specifications;
    }),
  ]),
);

// --- The files beside a document --------------------------------------------

/** The page's files of each document, as its last output request gave them. */
const beside = new Map<string, File[]>();

/** The files a document sees: the page's, and Abella's own specifications it names. */
function filesOf(uri: string, text: string): string {
  const own = beside.get(uri) ?? [];
  const names = new Set(own.map(([name]) => name));
  const files = [...own];
  const all = [text, ...own.map(([, t]) => t)].join("\n");
  for (const [name, { sig, mod }] of Object.entries(specifications)) {
    if (names.has(`${name}.sig`) || names.has(`${name}.mod`) || !all.includes(name)) continue;
    files.push([`${name}.sig`, sig], [`${name}.mod`, mod]);
  }
  return JSON.stringify(files);
}

const checkedOf = ({ uri, text }: { uri: string; text: string }): Checked =>
  documents.open(uri, text, filesOf(uri, text));

/** The document of an output's request, and the page's files with it. */
function asked(ctx: ProduceContext): Checked {
  const files = ctx.files.map(({ name, text }): File => [name, text]);
  const { uri } = ctx.document;
  if (JSON.stringify(files) !== JSON.stringify(beside.get(uri) ?? [])) {
    beside.set(uri, files);
    // What the editor's side said of the document, it said without these files.
    const shown = latest.get(uri);
    if (shown?.text === ctx.document.text) void again(shown);
  }
  return checkedOf(ctx.document);
}

// --- Problems ----------------------------------------------------------------

/** What to say of a command that failed. */
function reason(outcome: Outcome, ms: number): string {
  switch (outcome.kind) {
    case "time":
      return ms < RUN
        ? `This command takes more than ${ms / 1000} seconds. Run gives it ${RUN / 1000}.`
        : `This command takes more than ${ms / 1000} seconds, the most one has here.`;
    case "stack":
      return "This command goes deeper than the browser's stack: it cannot be checked here.";
    case "memory":
      return "This command needs more memory than the browser gives: it cannot be checked here.";
    default:
      return outcome.message ?? "The command failed.";
  }
}

const OPENING = /^Opening: \.\/(.+)$/;

/** The problem of a command that failed. */
function failure(checked: Checked, index: number, outcome: Outcome, ms: number): Problem {
  const { text, commands } = checked;
  const command = commands[index] as Checked["commands"][number];
  let message = reason(outcome, ms);
  let start = command.start;
  let end = command.end;
  if (outcome.range) {
    start = text.fromBytes(outcome.range[0]);
    end = Math.max(text.fromBytes(outcome.range[1]), start + 1);
  }
  const missing = OPENING.exec(message)?.[1];
  if (missing) message = `There is no file ${missing} beside the code.`;
  return {
    range: text.range(start, Math.min(end, text.text.length)),
    severity: outcome.kind === "time" && ms < RUN ? 3 : 1,
    message,
    source: "abella",
  };
}

/** The problem of the text after the last command. */
function unread(checked: Checked): Problem | undefined {
  const { text, rest } = checked;
  if (!rest) return undefined;
  const problem = (start: number, end: number, message: string): Problem => ({
    range: text.range(start, end),
    severity: 1,
    message,
    source: "abella",
  });
  const illegal = /^Illegal character/.test(rest.message)
    ? illegalAt(text.text, rest.start)
    : undefined;
  if (illegal !== undefined) {
    const character = String.fromCodePoint(text.text.codePointAt(illegal) as number);
    return problem(
      illegal,
      illegal + character.length,
      `Illegal character ${character}: outside comments Abella takes ASCII only.`,
    );
  }
  return problem(rest.start, rest.end, `${rest.message.replace(/\.$/, "")}.`);
}

/** The warnings of command `index`, each at the command. */
const warned = (checked: Checked, index: number, outcome: Outcome): Problem[] => {
  const command = checked.commands[index] as Checked["commands"][number];
  return heard(outcome.said).warnings.map((message) => ({
    range: checked.text.range(command.start, command.end),
    severity: 2,
    message,
    source: "abella",
  }));
};

/** The place of the command that declares `name`, before command `end`: the name in it. */
function declared(checked: Checked, name: string, end: number) {
  for (let i = Math.min(end, checked.commands.length) - 1; i >= 0; i--) {
    const command = checked.commands[i] as Checked["commands"][number];
    if (!command.text.includes(name)) continue;
    if (!engine.declares(command.text).some(([, declares]) => declares === name)) continue;
    const place = namesOf(command.text).find((n) => n.name === name);
    if (place) return checked.text.range(command.start + place.from, command.start + place.to);
  }
  return undefined;
}

/** The problem of a proof that is open at the end of the text. */
async function open(checked: Checked, done: number): Promise<Problem | undefined> {
  const proof = await checked.at(done, (mark) => engine.goals(mark));
  if (!proof) return undefined;
  const last = checked.commands.at(-1) as Checked["commands"][number];
  return {
    range: declared(checked, proof.theorem, done) ?? checked.text.range(last.start, last.end),
    severity: 1,
    message: `The proof of ${proof.theorem} is not complete.`,
    source: "abella",
  };
}

/** Checks a whole document: how far it goes, and its problems. */
async function check(
  checked: Checked,
  ms: number,
  options: { running?(index: number): void; stop?(): boolean; ran?(i: number, o: Outcome): void },
): Promise<{ done: number; problems: Problem[]; quit: boolean }> {
  let warnings: Problem[] = [];
  const { done, last } = await checked.advance(checked.commands.length, {
    ...options,
    ms,
    ran(index, outcome) {
      if (index === 0) warnings = [];
      warnings.push(...warned(checked, index, outcome));
      options.ran?.(index, outcome);
    },
  });
  if (last?.status === "quit") return { done, problems: warnings, quit: true };
  const problem = last
    ? failure(checked, done, last, ms)
    : done < checked.commands.length
      ? undefined
      : (unread(checked) ?? (await open(checked, done)));
  return { done, problems: [...warnings, ...(problem ? [problem] : [])], quit: false };
}

// --- The editor --------------------------------------------------------------

/** The document as the editor's side last had it. */
const latest = new Map<string, Document>();

/** Tells the host what is still to be checked up to `end`, once that takes a while. */
function telling(document: Document, checked: Checked, end: number) {
  const began = performance.now();
  return (index: number) => {
    if (performance.now() - began < 100) return;
    const { start } = checked.commands[index] as Checked["commands"][number];
    serving.checking(document, [checked.text.range(start, end)]);
  };
}

async function diagnose(document: Document): Promise<Diagnostic[]> {
  latest.set(document.uri, document);
  const checked = checkedOf(document);
  const stop = () => latest.get(document.uri) !== document;
  const { problems } = await check(checked, TYPING, {
    stop,
    running: telling(document, checked, checked.commands.at(-1)?.end ?? 0),
  });
  if (!stop()) serving.checking(document, []);
  return problems;
}

/** Says again what is wrong with a document: its files came after its text. */
async function again(document: Document): Promise<void> {
  const params = {
    uri: document.uri,
    version: document.version,
    diagnostics: await diagnose(document),
  };
  if (latest.get(document.uri) === document)
    scope.postMessage(
      JSON.stringify({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params }),
    );
}

/** The command an offset is in or right after, if any, and how many end before it. */
function place(checked: Checked, offset: number) {
  const before = checked.commands.filter((c) => c.end < offset).length;
  const command = checked.commands[before];
  return { before, command: command && command.start <= offset ? command : undefined };
}

const SPECIFICATION = /^\s*Specification\s+"([^"]+)"/;

async function hover(document: Document, position: Position): Promise<string | null> {
  const checked = checkedOf(document);
  const offset = checked.text.offset(position);
  const { before, command } = place(checked, offset);
  if (!command) return null;
  const quoted = SPECIFICATION.exec(command.text)?.[1];
  if (quoted !== undefined) {
    const files = new Map(JSON.parse(checked.files) as File[]);
    const texts = [`${quoted}.sig`, `${quoted}.mod`].flatMap((name) => {
      const text = files.get(name);
      return text === undefined ? [] : [`${name}\n\n${fenced(text.trimEnd())}`];
    });
    return texts.length > 0 ? texts.join("\n\n") : null;
  }
  const named = nameAt(command.text, offset - command.start);
  if (!named || boundIn(command.text).has(named.name)) return null;
  // Before the command first: that is where it reads the name. A name it gives is there after it.
  const { done } = await checked.advance(before + 1, { ms: TYPING });
  for (const n of [before, before + 1]) {
    if (n > done) break;
    const found = await checked.at(n, (mark) => engine.describe(mark, named.name, true));
    if (found) return described(found);
  }
  return null;
}

/** LSP's numbers for the kinds of names. */
const NAME_KINDS: Record<string, number> = {
  hypothesis: 5,
  variable: 6,
  proved: 18,
  skip: 18,
  axiom: 18,
  definition: 3,
  constant: 21,
  kind: 7,
};
const KEYWORD = 14;

async function completion(document: Document, position: Position): Promise<CompletionItem[]> {
  const checked = checkedOf(document);
  const { before } = place(checked, checked.text.offset(position));
  const { done } = await checked.advance(before, { ms: TYPING });
  const [names, proof] = await checked.at(Math.min(before, done), (mark) => [
    engine.names(mark),
    engine.goals(mark),
  ]);
  const words = [...(proof ? TACTICS : COMMANDS), ...WORDS];
  return [
    ...names
      .filter(([name]) => /^\w/.test(name))
      .map(([label, kind, detail]) => ({
        label,
        detail,
        ...(NAME_KINDS[kind] ? { kind: NAME_KINDS[kind] } : {}),
      })),
    ...[...new Set(words)].map((label) => ({ label, kind: KEYWORD })),
  ];
}

function definition(params: unknown) {
  const { textDocument, position } = params as {
    textDocument: { uri: string };
    position: Position;
  };
  const document = latest.get(textDocument.uri);
  if (!document) return null;
  const checked = checkedOf(document);
  const offset = checked.text.offset(position);
  const { before, command } = place(checked, offset);
  const named = command && nameAt(command.text, offset - command.start);
  if (!named || boundIn(command.text).has(named.name)) return null;
  const range = declared(checked, named.name, before + 1);
  return range ? { uri: document.uri, range } : null;
}

// --- Outputs -----------------------------------------------------------------

/** How often the host hears which command runs, in ms: it takes a hundred messages a second. */
const TELL = 20;

/** How a request goes through the commands: the time runs for each apart, until it is cancelled. */
function stepping(
  ctx: { firstLine: number; signal: AbortSignal; step(name: string): void },
  checked: Checked,
  ms: number,
) {
  let told = Number.NEGATIVE_INFINITY;
  return {
    ms,
    stop: () => ctx.signal.aborted,
    running(index: number) {
      if (performance.now() - told < TELL) return;
      told = performance.now();
      const line = (checked.commands[index] as Checked["commands"][number]).line - 1;
      ctx.step(
        `${line < ctx.firstLine ? "a command in" : "the command at"} ${lineName(line, ctx.firstLine)}`,
      );
    },
  };
}

/** The goals after the command the position is in, and what that command says. */
async function goals(ctx: ProduceContext) {
  const checked = asked(ctx);
  const position = ctx.range?.start ?? START;
  const offset = checked.text.offset(position);
  const wanted = checked.commands.filter((c) => c.start < offset).length;
  const { done, last } = await checked.advance(wanted, stepping(ctx, checked, ASKED));
  if (ctx.signal.aborted) return "error" as const;
  const proof = await checked.at(done, (mark) => engine.goals(mark));
  const items: Item[] = proof ? goalsItems(proof, position) : [];
  const { printed } = heard((last ?? checked.outcome(done - 1))?.said ?? []);
  const text: string[] = [...printed];
  if (last?.status === "failed") {
    const { range, message } = failure(checked, done, last, ASKED);
    text.push(`Error at ${lineName(range.start.line, ctx.firstLine)}: ${message}`);
  }
  if (!proof && text.length === 0) text.push("No proof is open here.");
  if (text.length > 0) items.push({ kind: "text/plain", data: printedText(text) });
  return { status: "ok" as const, items };
}

/** The names of the theorems and axioms among the first `done` commands of the reader's code. */
function named(checked: Checked, done: number, firstLine: number): string[] {
  const names = checked.commands
    .slice(0, done)
    .filter((c) => c.line > firstLine)
    .flatMap((c) => engine.declares(c.text))
    .filter(([kind]) => kind === "theorem" || kind === "axiom")
    .map(([, name]) => name);
  return [...new Set(names)];
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The run: each command that prints with what it prints, then what was proved, or what failed. */
async function run(ctx: ProduceContext) {
  const checked = asked(ctx);
  let items: Item[] = [];
  let next = 0;
  let sent = performance.now();
  const flush = () => {
    if (items.length > 0) ctx.emit(items);
    items = [];
    sent = performance.now();
  };
  const { done, problems } = await check(checked, RUN, {
    ...stepping(ctx, checked, RUN),
    ran(index, outcome) {
      if (index < next) return;
      next = index + 1;
      const command = checked.commands[index] as Checked["commands"][number];
      const printed = heard(outcome.said).printed.filter((m) => m !== "Proof completed");
      if (command.line <= ctx.firstLine || printed.length === 0) return;
      const source = checked.text.range(command.start, command.end);
      items.push(
        { kind: CODE_KIND, data: { language: "abella", text: command.text }, source },
        { kind: "text/plain", data: printedText(printed), source },
      );
      if (performance.now() - sent > FLUSH) flush();
    },
  });
  if (ctx.signal.aborted) return "error" as const;
  flush();
  const failed = problems.some((p) => p.severity === 1);
  if (!failed) {
    const { said, theorems } = await checked.at(done, (mark) => ({
      said: engine.finish(mark).said,
      theorems: engine.theorems(mark, named(checked, done, ctx.firstLine)),
    }));
    const proved = theorems.filter(([, , how]) => how === "proved").length;
    const notes = heard(said).printed;
    items.push({
      kind: "text/plain",
      data: printedText([
        proved > 0 ? `Checked. ${count(proved, "theorem")} proved.` : "Checked.",
        ...notes,
      ]),
    });
  }
  if (problems.length > 0) items.push({ kind: DIAGNOSTICS_KIND, data: problems });
  return { status: failed ? ("error" as const) : ("ok" as const), items };
}

const HOW: Record<string, string> = { proved: "proved", skip: "skipped", axiom: "axiom" };

/** The theorems and axioms of the document, or why it does not check. */
async function theorems(ctx: ProduceContext) {
  const checked = asked(ctx);
  const { done, problems } = await check(checked, TYPING, stepping(ctx, checked, TYPING));
  if (ctx.signal.aborted) return "error" as const;
  const wrong = problems.filter((p) => p.severity !== 2);
  if (wrong.length > 0)
    return { status: "error" as const, items: [{ kind: DIAGNOSTICS_KIND, data: wrong }] };
  const rows = await checked.at(done, (mark) =>
    engine.theorems(mark, named(checked, done, ctx.firstLine)),
  );
  if (rows.length === 0) return "ok" as const;
  const data = {
    columns: ["Name", "Statement", "Proof"],
    rows: rows.map(([name, statement, how]) => [name, statement, HOW[how] ?? how]),
  };
  return { status: "ok" as const, items: [{ kind: TABLE_KIND, data }] };
}

/** The detail of a name of the goals. */
async function inspect(document: Document, item: string, tag: string) {
  const position = parseGoalsId(item);
  const found = parseTagId(tag);
  if (!position || !found) return null;
  const checked = checkedOf(document);
  const offset = checked.text.offset(position);
  const wanted = checked.commands.filter((c) => c.start < offset).length;
  const { done } = await checked.advance(wanted, { ms: ASKED });
  const own = await checked.at(done, (mark) =>
    inGoal(engine.goals(mark)?.goals[found.goal], found.name),
  );
  if (own) return { contents: fenced(own) };
  const known = await checked.at(done, (mark) => engine.describe(mark, found.name, false));
  if (!known) return null;
  const range = declared(checked, found.name, done);
  return { contents: described(known), ...(range ? { definition: range } : {}) };
}

// --- The server --------------------------------------------------------------

const serving = serve({
  name: "abella",
  version: "0.1.0",
  outputs: OUTPUTS,
  features: ["files"],
  capabilities: { definitionProvider: true },
  diagnose,
  hover,
  completion,
  requests: { "textDocument/definition": definition },
  produce: { goals, run, theorems },
  async step({ document, from, to, signal }) {
    const checked = checkedOf(document);
    const target = stepTarget(
      checked.commands.map((c) => checked.text.position(c.end)),
      from,
      to,
    );
    const end = checked.text.offset(target);
    const wanted = checked.commands.filter((c) => c.end <= end).length;
    const { done } = await checked.advance(wanted, {
      ms: ASKED,
      stop: () => signal.aborted,
      running: telling(document, checked, end),
    });
    serving.checking(document, []);
    const last = checked.commands[done - 1];
    return last ? checked.text.position(last.end) : START;
  },
  inspect: ({ document, item, tag }) => inspect(document, item, tag),
});
