/**
 * Checks what the conformance kit does not ask of the shell package. Run by the
 * `shell-behaviour` check, under Node.js in the world the sandbox frame gives a worker, with
 * GNU Bash and GNU's tools on the PATH to compare with:
 *
 *   node languages/shell/check.ts <package-dir>
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";
import { applyItems } from "@paidia/core/items";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) return console.log(`ok   ${name}`);
  failed++;
  console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
}

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

async function produce(text: string, output = "run") {
  const uri = pkg.open(text, { uri: "playground:///check/main.sh" });
  const result = await pkg.produce(
    { output, textDocument: { uri }, trigger: output === "run" ? "run" : "change" },
    { timeoutMs: 120_000 },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const items = applyItems([], result.items);
  const written = items
    .filter((i) => i.kind === "text/x-ansi")
    .map((i) => i.data as { stream: string; text: string });
  const of = (stream: string) =>
    written
      .filter((w) => w.stream === stream)
      .map((w) => w.text)
      .join("");
  return {
    status: result.status,
    all: written.map((w) => w.text).join(""),
    stdout: of("stdout"),
    stderr: of("stderr"),
    kinds: items.map((i) => i.kind).filter((kind) => kind !== "text/x-ansi"),
    items,
  };
}

// The scripts of scripts/ print here what GNU Bash prints, and end with its status.
const scripts = join(import.meta.dirname, "scripts");
for (const file of readdirSync(scripts).sort()) {
  const text = readFileSync(join(scripts, file), "utf8");
  const cwd = mkdtempSync(join(tmpdir(), "shell-"));
  writeFileSync(join(cwd, "main.sh"), text);
  const gnu = spawnSync("bash", ["main.sh"], {
    cwd,
    input: "",
    encoding: "utf8",
    env: { PATH: process.env["PATH"], HOME: cwd, LC_ALL: "C.UTF-8" },
  });
  const here = await produce(text);
  const status = /The script exited with status (\d+)\.\n$/.exec(here.stderr)?.[1] ?? "0";
  expect(
    `${file} is as in GNU Bash`,
    { stdout: here.stdout, status },
    { stdout: gnu.stdout, status: String(gnu.status) },
  );
}

const order = await produce("echo a; echo b >&2; echo c; nope; echo d | cat; exit 3\n");
expect(
  "the two streams come in the order written, then the status",
  [order.status, order.all],
  [
    "error",
    "a\nb\nc\nmain.sh: line 1: nope: command not found\nd\nThe script exited with status 3.\n",
  ],
);

const absent = await produce(
  "for c in curl wget ssh nc http; do command -v $c; $c example.org; done; (: < /dev/tcp/example.org/80) 2> /dev/null || echo closed\n",
);
expect(
  "no command reaches a network",
  [absent.stdout, absent.stderr.match(/: command not found\n/g)?.length],
  ["closed\n", 5],
);

const deep = await produce('f() { (($1 == 0)) && echo "end" || f $(($1 - 1)); }; f 150\n');
expect("a function calls itself 150 deep", [deep.status, deep.all], ["ok", "end\n"]);
const endless = await produce("echo start; f() { f; }; f\n");
expect(
  "a function that never stops calling itself ends the run",
  [endless.status, endless.all],
  ["error", "start\nmain.sh: calls nested too deep\n"],
);
expect("and the next run is whole", (await produce("echo $((1 + 1))\n")).all, "2\n");

const many = await produce(
  "for i in {1..20000}; do :; done; echo $i; seq 150000 | tail -n 1; seq 3000 | sed ':a;N;$!ba;s/\\n/,/g' | wc -c\n",
);
expect("long ranges and streams are whole", many.all, "20000\n150000\n13893\n");

const left = await produce("mkdir d; echo hi > d/a.txt; ln -s d/a.txt b\n");
expect("the files a script leaves are a tree", left.items.at(-1)?.data, {
  label: "Files",
  kind: "directory",
  children: [
    { label: "b → d/a.txt", kind: "file", children: [] },
    {
      label: "d/",
      kind: "directory",
      children: [
        { label: "a.txt (3 bytes)", kind: "file", children: [{ label: "hi", kind: "line" }] },
      ],
    },
  ],
});

const checked = await produce('x=$1\necho "🐚" $x\n', "check");
expect(
  "ShellCheck's findings are an output, with places in UTF-16",
  checked.items.map((i) =>
    (i.data as { code: string; range: unknown }[]).map((d) => [d.code, d.range]),
  ),
  [[["SC2086", { start: { line: 1, character: 10 }, end: { line: 1, character: 12 } }]]],
);
const clean = await produce("echo fine\n", "check");
expect("a script it accepts is said to be so", [clean.status, clean.kinds], ["ok", ["text/plain"]]);
await pkg.close();

// The editor: a finding's fix is a code action.
const lsp = await startPackage(dir, { roles: ["lsp"], variant: 0 });
const uri = lsp.open("echo $1\n", { uri: "playground:///check/fix.sh" });
await lsp.diagnostics(uri);
const place = { line: 0, character: 6 };
const actions = (await lsp.request("textDocument/codeAction", {
  textDocument: { uri },
  range: { start: place, end: place },
  context: { diagnostics: [] },
})) as { title: string; edit: { changes: Record<string, { newText: string }[]> } }[];
expect(
  "a finding has ShellCheck's fix",
  actions.map((a) => a.edit.changes[uri]?.map((e) => e.newText)),
  [['"', '"']],
);
await lsp.close();

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
