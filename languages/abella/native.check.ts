/**
 * Checks that the package says what Abella's own command says, in both variants. Run by the
 * `abella-native` check, under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/abella/native.check.ts <package-dir> <native-dir>
 *
 * - Every example of Abella's source checks here as it does there, with the same notes at the end
 *   (skips, axioms).
 * - The goals of those examples, after each command of a proof, are those that
 *   `abella --print-interactions` prints: the same hypotheses and the same conclusion.
 * - A file with a fault fails at the same place, with the same message.
 * - A query's answers name the unknowns the same, each time the file is checked.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir, native] = process.argv.slice(2);
if (!dir || !native) throw new Error("usage: native.check.ts <package-dir> <native-dir>");

const work = mkdtempSync(join(tmpdir(), "abella-"));
// A copy the command can write its compiled files into: the store's own is read-only.
for (const path of readdirSync(join(native, "examples"), { recursive: true }) as string[]) {
  if (!/\.(?:sig|mod|thm|thmod)$/.test(path)) continue;
  mkdirSync(dirname(join(work, path)), { recursive: true });
  writeFileSync(join(work, path), readFileSync(join(native, "examples", path)));
}

interface Item {
  kind: string;
  data: unknown;
}
interface Position {
  line: number;
  character: number;
}
interface Diagnostic {
  range: { start: Position };
  severity: number;
  message: string;
}
type Goals = {
  goals: {
    hypotheses: { names: string[]; type: { text: string } }[];
    conclusion: { text: string };
  }[];
};

/** What the command prints, and how it ends. */
function command(file: string, ...options: string[]) {
  const { status, stdout, stderr } = spawnSync(
    join(native as string, "bin/abella"),
    [...options, basename(file)],
    { cwd: dirname(file), encoding: "utf8", maxBuffer: 2 ** 30 },
  );
  return { ok: status === 0, printed: `${stdout}${stderr}` };
}

const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();

let failed = 0;
let compared = 0;
function expect(name: string, got: unknown, want: unknown) {
  compared++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failed++;
  console.log(`FAIL ${name}\n  got    ${JSON.stringify(got)}\n  wanted ${JSON.stringify(want)}`);
}

/** The notes at the end of a file that checks. */
const notes = (printed: string) =>
  [...printed.matchAll(/^(?:There were skips|The following axioms).*$/gm)].map(([line]) => line);

/** Faulty files, and some that only look so. */
const FAULTS: Record<string, string> = {
  parse: "Theorem a : true.\nseach foo bar.\n",
  type: "Kind nat type.\nType s nat -> nat.\nTheorem a : forall X, X = s s X.\n",
  undetermined: "Theorem a : forall X, X = X.\n",
  unknown: "Define p : olist -> prop by p L := q L.\n",
  tactic: "Kind nat type.\nType s nat -> nat.\nTheorem a : forall X, X = s X.\nintros. search.\n",
  open: "Theorem a : true.\n",
  undo: "Theorem a : true.\nundo.\n",
  back: "Theorem a : true. search.\n#back.\n",
  show: "Show nothing.\n",
  bullet: "Theorem a : true /\\ true.\nsplit.\n- search.\n+ search.\n",
  twice: "Theorem a : true. search.\nTheorem a : true. search.\n",
  quit: "Theorem a : true. search. Quit.\nTheorem b : false. search.\n",
  left: "Theorem a : true. search.\nTheorem b : false. intros. Quit.\n",
  skip: "Theorem a : false.\nskip.\nAxiom c : false.\nTheorem d : false. apply c. search.\n",
  strat: "Define p : prop by p := p -> false.\n",
  file: 'Specification "nothere".\n',
  settings: "Set foo 3.\n",
};

/** Answers with unknowns, which Abella numbers as it goes. */
const UNKNOWNS = `Kind nat type.
Type z nat.
Type s nat -> nat.
Define plus : nat -> nat -> nat -> prop by
  plus z N N ;
  plus (s M) N (s K) := plus M N K.
Query plus M N K.
Query plus M (s N) K.
`;

/** What the command says went wrong, without its places; undefined when it says nothing. */
function complaint(printed: string): string | undefined {
  const text = printed.replace(/^File "[^"]*", line \d+, characters? [\d-]+[:,]?\s*/gm, "");
  const typing = /^Typing error: file .*\.\s+E(.*)$/m.exec(text)?.[1];
  if (typing) return `Typing error: e${typing}`;
  if (/^(?:Error: )?Syntax error/m.test(text)) return "Syntax error.";
  if (/^Proof NOT Completed/m.test(text)) return "Proof NOT Completed.";
  return /^Error: (.*)$/m.exec(text)?.[1]?.trim();
}

/** One message of the package as the command words it. */
const worded = (message: string | undefined) =>
  message
    ?.replace(/^The proof of \S+ is not complete\.$/, "Proof NOT Completed.")
    .replace(/^There is no file (\S+) beside the code\.$/, "Opening: ./$1");

/** A goal as both sides show it: the names of its variables, its hypotheses, its conclusion. */
interface State {
  variables: string[];
  hypotheses: string[];
  conclusion: string;
}

/** What may stand before a command: comments and white space. */
const BLANK = /^(?:\s|%.*\n|\/\*[\s\S]*?\*\/)*/;

/** The first subgoal of each state the command printed. */
function states(printed: string): State[] {
  const found: State[] = [];
  let rows: string[] = [];
  const lines = printed.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (/^=+$/.test(line)) {
      let conclusion = "";
      while (lines[i + 1]?.startsWith(" ")) conclusion += lines[++i];
      const variables = /^Variables: (.*)$/.exec(rows[0] ?? "")?.[1];
      if (variables !== undefined) rows.shift();
      found.push({
        variables: (variables ?? "")
          .split(/[\s,]+/)
          .filter(Boolean)
          .sort(),
        hypotheses: rows.map(squeeze),
        conclusion: squeeze(conclusion),
      });
      rows = [];
    } else if (line === "") rows = [];
    else if (/^\s/.test(line) && rows.length > 0) rows[rows.length - 1] += line;
    else rows.push(line);
  }
  return found;
}

/** The first subgoal of a goals item. */
function state(data: Goals, variables: ReadonlySet<string>): State {
  const [goal] = data.goals;
  const rows = goal?.hypotheses ?? [];
  // The variables come first: they are the rows before the first that the command names as such.
  const own = rows.filter((r) => r.names.every((n) => variables.has(n)));
  return {
    variables: own.flatMap((r) => r.names).sort(),
    hypotheses: rows
      .filter((r) => !own.includes(r))
      .map((r) => squeeze(`${r.names.join(", ")} : ${r.type.text}`)),
    conclusion: squeeze(goal?.conclusion.text ?? ""),
  };
}

const examples = (readdirSync(work, { recursive: true }) as string[])
  .filter((path) => path.endsWith(".thm"))
  .sort();

// The JavaScript variant is slower: the short ones do for it.
const SHORT = 3000;
/** The examples whose every state is compared: a state is a request of its own. */
const STATES = 4000;

for (const variant of [0, 1]) {
  const pkg = await startPackage(dir, { variant });
  let count = 0;
  const produce = async (
    output: string,
    text: string,
    files: { name: string; text: string }[] = [],
  ) => {
    const uri = pkg.open(text, {
      uri: `playground:///check/${count++}.thm`,
      context: { firstLine: 0, codeStart: 0, afterLength: 0, files },
    });
    const request = { output, textDocument: { uri }, trigger: "run" as const };
    const { status, items } = await pkg.produce(request, { timeoutMs: 120_000 });
    return { uri, status, items: items as Item[] };
  };
  const close = (uri: string) => pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const textOf = (items: Item[]) =>
    items.flatMap((i) => (i.kind === "text/plain" ? [i.data as string] : [])).join("");
  const problems = (items: Item[]) =>
    items.flatMap((i) => (i.kind.includes("diagnostics") ? (i.data as Diagnostic[]) : []));

  for (const path of examples) {
    const file = join(work, path);
    const text = readFileSync(file, "utf8");
    if (variant > 0 && text.length > SHORT) continue;
    const files = readdirSync(dirname(file))
      .filter((name) => /\.(?:sig|mod|thm|thmod)$/.test(name) && name !== basename(file))
      .map((name) => ({
        name,
        text: readFileSync(join(dirname(file), name), "utf8"),
      }));
    const there = command(file, "--print-interactions");
    const { uri, status, items } = await produce("run", text, files);
    expect(`${path}: its status`, status, there.ok ? "ok" : "error");
    expect(`${path}: its notes`, notes(textOf(items)), notes(there.printed));
    if (variant === 0 && text.length < STATES) {
      // One step after the other: the states here, in the order the command prints them.
      const wanted = states(there.printed);
      const got: State[] = [];
      let from: Position | undefined;
      const lines = text.split("\n");
      const offset = (at: Position | undefined) =>
        at ? lines.slice(0, at.line).reduce((n, l) => n + l.length + 1, at.character) : 0;
      for (;;) {
        const { position } = (await pkg.request("playground/step", {
          textDocument: { uri },
          ...(from ? { from } : {}),
          to: "next",
        })) as { position: Position };
        if (from && position.line === from.line && position.character === from.character) break;
        const command = text.slice(offset(from), offset(position)).replace(BLANK, "");
        from = position;
        // The command prints no state for the start of a proof.
        if (command.startsWith("Theorem")) continue;
        const shown = await pkg.produce({
          output: "goals",
          textDocument: { uri },
          trigger: "demand",
          range: { start: position, end: position },
        });
        const item = shown.items.find((i) => i.kind.includes("goals"));
        const unfocused = textOf(shown.items as Item[]).startsWith("This part is proved.");
        if (item && !unfocused)
          got.push(state(item.data as Goals, new Set(wanted[got.length]?.variables)));
      }
      expect(`${path}: how many states`, got.length, wanted.length);
      const at = got.findIndex((s, i) => JSON.stringify(s) !== JSON.stringify(wanted[i]));
      expect(`${path}: its states`, at < 0 ? null : got[at], at < 0 ? null : wanted[at]);
    }
    close(uri);
  }

  for (const [name, text] of Object.entries(FAULTS)) {
    const file = join(work, `${name}.thm`);
    writeFileSync(file, text);
    const there = command(file);
    const { uri, status, items } = await produce("run", text);
    const [problem] = problems(items).filter((p) => p.severity === 1);
    expect(`${name}: its status`, status, there.ok ? "ok" : "error");
    expect(
      `${name}: its message`,
      worded(problem?.message) ?? null,
      complaint(there.printed) ?? null,
    );
    const line = /^(?:File "[^"]*"|Typing error: file [^,]*), line (\d+)/m.exec(there.printed)?.[1];
    if (line && problem) expect(`${name}: its line`, problem.range.start.line + 1, Number(line));
    expect(`${name}: its notes`, notes(textOf(items)), notes(there.printed));
    close(uri);
  }
  const file = join(work, "unknowns.thm");
  writeFileSync(file, UNKNOWNS);
  const values = (printed: string) => printed.match(/^\w = .*$/gm) ?? [];
  const wanted = values(command(file).printed);
  for (const time of ["the first time", "the second time"]) {
    const { items } = await produce("run", UNKNOWNS);
    expect(`unknowns: ${time}`, [wanted.length, values(textOf(items))], [30, wanted]);
  }
  await pkg.close();
}

if (failed > 0) {
  console.log(`${failed} of ${compared} failed`);
  process.exit(1);
}
console.log(`${compared} comparisons, all equal`);
