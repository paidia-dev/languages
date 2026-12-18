/**
 * The Lean package's own checks, on the worker as a remote starts it (client.ts):
 *
 *   node languages/lean/verify.ts <package-dir> <entries.json>             (lean-examples)
 *   node languages/lean/verify.ts <package-dir> <entries.json> --native <lean>   (lean-native)
 *
 * `entries.json` is the package's native entries (`passthru.native`). The first form runs every
 * example twice (a second run shows that runs do not affect each other: its printed text equals
 * `<name>.expected`, its status the manifest's), the goals of a proof with a tag in each and a
 * tag's detail, the plain goals of a host without the goals kind, what Lean still checks, and a
 * program that reads its input and arguments. The second is the oracle every build of Lean the
 * package runs must match (a browser build too): each example's messages from `lean --json`, and
 * `main`'s output from `lean --run`, equal the package's.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { type Client, type Entry, start } from "./client.ts";

const run = promisify(execFile);
const GOALS = "application/vnd.playground.goals+json";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

const args = process.argv.slice(2);
const [dir, entriesPath] = args;
const native = args.includes("--native") ? args[args.indexOf("--native") + 1] : undefined;
if (!dir || !entriesPath)
  throw new Error("usage: verify.ts <package-dir> <entries.json> [--native <lean>]");

const entries = JSON.parse(await readFile(entriesPath, "utf8")) as Record<string, Entry>;
const entry = entries["lean"];
if (!entry) throw new Error(`${entriesPath}: no entry for the worker lean`);
const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as {
  examples: { name: string; path: string; expected?: string; status?: string }[];
};

interface Item {
  id?: string;
  kind: string;
  data: unknown;
}
interface Diagnostic {
  range: { start: { line: number; character: number } };
  severity: number;
  message: string;
}

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string): void {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

/** The text a reader sees of a run, as the conformance kit prints it: the text items. */
const printed = (items: Item[]) =>
  items
    .filter((i) => i.kind === "text/plain")
    .map((i) => String(i.data))
    .join("");

/** Each diagnostic as `line:column severity: message`, from 1. */
const problems = (items: Item[]) =>
  items
    .filter((i) => i.kind === DIAGNOSTICS)
    .flatMap((i) => i.data as Diagnostic[])
    .map(
      (d) =>
        `${d.range.start.line + 1}:${d.range.start.character} ${["", "error", "warning"][d.severity]}: ${d.message}`,
    );

let documents = 0;
function open(client: Client, text: string): string {
  const uri = `playground:///lean/check${++documents}.lean`;
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "lean", version: 1, text },
  });
  return uri;
}

async function produce(
  client: Client,
  uri: string,
  output: string,
  extra: Record<string, unknown> = {},
): Promise<{ status: string; items: Item[] }> {
  const reply = await client.request("playground/produce", {
    output,
    textDocument: { uri },
    trigger: output === "run" ? "run" : "demand",
    ...extra,
  });
  if (reply["error"]) throw new Error(`${output}: ${JSON.stringify(reply["error"])}`);
  return reply["result"] as { status: string; items: Item[] };
}

/** The position of `needle`'s first occurrence in `text`, plus `shift` characters. */
function at(text: string, needle: string, shift = 0) {
  const offset = text.indexOf(needle);
  if (offset < 0) throw new Error(`no ${needle}`);
  const before = text.slice(0, offset + shift).split("\n");
  return { line: before.length - 1, character: (before.at(-1) ?? "").length };
}

const host = { kinds: [GOALS, "text/plain", DIAGNOSTICS], features: ["checking"] };
const client = await start(dir, entry, host);
const examples = await Promise.all(
  manifest.examples.map(async (e) => ({
    ...e,
    text: await readFile(join(dir, e.path), "utf8"),
    expected: e.expected === undefined ? undefined : await readFile(join(dir, e.expected), "utf8"),
  })),
);

if (native === undefined) {
  // --- The examples, twice. ----------------------------------------------
  for (const e of examples) {
    const uri = open(client, e.text);
    for (const round of [1, 2]) {
      const result = await produce(client, uri, "run");
      expect(
        `${e.name} (run ${round})`,
        result.status === (e.status ?? "ok") &&
          (e.expected === undefined || printed(result.items) === e.expected),
        () => `status ${result.status}, printed ${JSON.stringify(printed(result.items))}`,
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
  const uri = open(client, proof);
  const position = at(proof, "unfold");
  const goals = await produce(client, uri, "goals", { range: { start: position, end: position } });
  const item = goals.items.find((i) => i.kind === GOALS);
  type Text = { text: string; tags?: { id: string; from: number; to: number }[] };
  const data = item?.data as
    | { goals: { hypotheses: { names: string[]; type: Text }[]; conclusion: Text }[] }
    | undefined;
  const goal = data?.goals[0];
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
  const inspect = async (tagId: string) => {
    const reply = await client.request("playground/inspect", {
      output: "goals",
      textDocument: { uri },
      item: item?.id,
      tag: tagId,
    });
    return reply["result"] as { contents: string; definition?: { start: { line: number } } };
  };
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
  const done = await produce(client, uri, "goals", {
    range: { start: at(proof, "omega", 5), end: at(proof, "omega", 5) },
  });
  expect("goals: a proof done says so", printed(done.items) === "No goals\n", () =>
    JSON.stringify(done.items),
  );

  // --- What Lean still checks: ranges, then none. ---------------------------
  await produce(client, uri, "run");
  const checking = client.notifications.filter(
    (n) =>
      n["method"] === "playground/checking" &&
      (n["params"] as { textDocument: { uri: string } }).textDocument.uri === uri,
  );
  const ranges = checking.map((n) => (n["params"] as { ranges: unknown[] }).ranges.length);
  expect(
    "checking: what Lean still checks, then nothing",
    ranges.length >= 2 && (ranges[0] ?? 0) > 0 && ranges.at(-1) === 0,
    () => JSON.stringify(ranges),
  );

  // --- A host without the goals kind gets text. ----------------------------
  const plain = await start(dir, entry, { kinds: ["text/plain", DIAGNOSTICS], features: [] });
  const plainUri = open(plain, proof);
  const text = await produce(plain, plainUri, "goals", {
    range: { start: position, end: position },
  });
  expect(
    "goals: as text for a host without the goals kind",
    printed(text.items) === "a b : Nat\n⊢ double (a + b) = double a + double b\n",
    () => JSON.stringify(text.items),
  );
  await plain.close();

  // --- Input and arguments; the next run sees neither. ----------------------
  const input = examples.find((e) => e.path.endsWith("input.lean"));
  if (!input) throw new Error("no input example");
  const inputUri = open(client, input.text);
  const given = await produce(client, inputUri, "run", { stdin: "Ada\n", argv: ["x", "y z"] });
  expect(
    "input: main reads its input and arguments",
    given.status === "ok" && printed(given.items) === "Hello, Ada!\nArguments: [x, y z]\n",
    () => JSON.stringify(given),
  );
  const none = await produce(client, inputUri, "run");
  expect(
    "input: the next run sees none of it",
    printed(none.items) === "Hello, world!\nArguments: []\n",
    () => JSON.stringify(none),
  );
  const exit = open(client, 'def main : IO UInt32 := do\n  IO.println "bye"\n  return 3\n');
  const exited = await produce(client, exit, "run");
  expect(
    "input: an exit code other than 0 is an error",
    exited.status === "error" && printed(exited.items) === "bye\n",
    () => JSON.stringify(exited),
  );
} else {
  // --- The oracle: native Lean's messages and output equal the package's. ---
  const work = join(dir, "examples");
  for (const e of examples) {
    const json = await run(native, ["--json", e.path], { cwd: dir }).catch(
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
    let stdin: string | undefined;
    let argv: string[] | undefined;
    if (/^def main\b/m.test(e.text) && wanted.length === 0) {
      stdin = "Ada\n";
      argv = ["x", "y z"];
      const child = execFile(native, ["--run", e.path, ...argv], { cwd: dir });
      child.stdin?.end(stdin);
      let out = "";
      child.stdout?.on("data", (c: string) => {
        out += c;
      });
      await new Promise((r) => child.on("close", r));
      text += out;
    }
    const uri = open(client, e.text);
    const got = await produce(client, uri, "run", {
      ...(stdin === undefined ? {} : { stdin }),
      ...(argv === undefined ? {} : { argv }),
    });
    expect(
      `native: ${e.name}`,
      printed(got.items) === text && problems(got.items).join("\n") === wanted.join("\n"),
      () =>
        `lean printed ${JSON.stringify(text)}, the package ${JSON.stringify(printed(got.items))}\n` +
        `lean said ${JSON.stringify(wanted)}, the package ${JSON.stringify(problems(got.items))}`,
    );
  }
  void work;
}

await client.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
