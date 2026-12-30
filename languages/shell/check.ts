/**
 * Checks what the conformance kit does not ask of the shell package. Run by the
 * `shell-behaviour` check, under Node.js in the world the sandbox frame gives a worker, with
 * GNU Bash and GNU's tools on the PATH to compare with:
 *
 *   node languages/shell/check.ts <package-dir>
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: check.ts <package-dir>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) return console.log(`ok   ${name}`);
  failed++;
  console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
}

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

async function produce(
  text: string,
  output = "run",
  stdin?: string,
  {
    name = "main",
    signal,
    beside = {},
  }: { name?: string; signal?: AbortSignal; beside?: Record<string, string> } = {},
) {
  const files = Object.entries(beside).map(([name, text]) => ({ name, text }));
  const uri = pkg.open(text, {
    uri: `playground:///check/${name}.sh`,
    context: { firstLine: 0, codeStart: 0, afterLength: 0, files },
  });
  const result = await pkg.produce(
    {
      output,
      textDocument: { uri },
      trigger: output === "run" ? "run" : "change",
      ...(stdin && { stdin }),
    },
    { timeoutMs: 120_000, ...(signal && { signal }) },
  );
  pkg.notify("textDocument/didClose", { textDocument: { uri } });
  const { items } = result;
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

/** Standard output and status of `text` in GNU Bash, its input a file, as with `bash main.sh < f`. */
function gnu(text: string, stdin = "") {
  const cwd = mkdtempSync(join(tmpdir(), "shell-"));
  writeFileSync(join(cwd, "main.sh"), text);
  const input = `${cwd}.in`;
  writeFileSync(input, stdin);
  const { stdout, status } = spawnSync("bash", ["main.sh"], {
    cwd,
    stdio: [openSync(input, "r"), "pipe", "pipe"],
    encoding: "utf8",
    env: { PATH: process.env["PATH"], HOME: cwd, LC_ALL: "C.UTF-8" },
  });
  return { stdout, status: String(status) };
}

/** The same here. */
async function here(text: string, stdin?: string) {
  const { stdout, stderr } = await produce(text, "run", stdin);
  return {
    stdout,
    status: /The script ended with exit status (\d+)\.\n$/.exec(stderr)?.[1] ?? "0",
  };
}

// The scripts of scripts/ print to standard output what GNU Bash prints, and end with its
// status. What they write to standard error may be worded differently, and is not compared.
const scripts = join(import.meta.dirname, "scripts");
for (const file of readdirSync(scripts).sort()) {
  const text = readFileSync(join(scripts, file), "utf8");
  expect(`${file}: standard output and status are GNU Bash's`, await here(text), gnu(text));
}

// The input, a script, and what GNU Bash 5 prints.
const CASES: [stdin: string, text: string, want: string][] = [
  // Each command takes its part of the input and leaves the rest to the next.
  ["c\na\nb\n", "{ head -n 1; sort; }", "c\na\nb\n"],
  ["a\nb\n", "cat; cat; read -r x || echo end", "a\nb\nend\n"],
  ["1\n3\n2\n", 'while read -r x; do echo "<$x>"; sort; done', "<1>\n2\n3\n"],
  [
    "a\nb\nc\nd\n",
    `mapfile -t -n 2 x; mapfile -t y; echo "\${x[*]}, \${y[*]}"; mapfile -t z; echo \${#z[@]}`,
    "a b, c d\n0\n",
  ],
  ["a\nb\n", "{ read -r x; cat; } | tr a-z A-Z; cat; echo end", "B\nend\n"],
  ["a\nb\nc\n", 'x=$(head -n 1); y=$(wc -l); echo "$x $y"; cat', "a 2\n"],
  [
    "a\nb\nc\nd\ne\n",
    "f() { read -r x; echo $x; }; f; eval f; (f); bash -c 'read -r x; echo $x'; cat",
    "a\nb\nc\nd\ne\n",
  ],
  // A command that reads files leaves it all.
  [
    "a\nb\n",
    "echo ab > f; while read -r x; do grep -c $x f; awk 1 f; sort f; done",
    "1\nab\nab\n1\nab\nab\n",
  ],
  // A pattern with a variable: what is quoted or escaped beside it is no pattern.
  [
    "",
    `n='([0-9]+)'; [[ '1 --> 2.5' =~ $n' --> '$n\\.\${n} ]] && echo "\${BASH_REMATCH[*]}"; [[ 1x25 =~ 1"."$n ]] || echo no`,
    "1 --> 2.5 1 2 5\nno\n",
  ],
  // Signs that the engine's patterns read otherwise when they are escaped, or cannot escape.
  [
    "",
    "[[ 'a > b → c' =~ ' > 'b' → ' ]] && echo yes; [[ 'foo bar' =~ \\<bar ]] || echo no",
    "yes\nno\n",
  ],
  // Braces, up to a million words.
  [
    "",
    `a=({1..1000000}); echo "\${#a[@]} \${a[-1]}"; a=({1..1000}{1..1000}); echo "\${#a[@]} \${a[-1]}"`,
    "1000000 1000000\n1000000 10001000\n",
  ],
  ["", "echo '{x}' > f; cat f", "{x}\n"],
  // The last number of a sequence of decimals, up and down.
  [
    "",
    "seq 0 0.1 0.3; seq 0.3 -0.1 0; seq -w 9.9 0.1 10.1; seq -f 'a%gb' 0.1 0.1 0.3",
    "0.0\n0.1\n0.2\n0.3\n0.3\n0.2\n0.1\n0.0\n09.9\n10.0\n10.1\na0.1b\na0.2b\na0.3b\n",
  ],
  // `source` with an input of its own leaves the script's to the rest.
  [
    "a\nb\n",
    `echo 'read -r x; echo "$x"' > lib; . ./lib < lib; source lib <<< here; . ./lib; cat`,
    `read -r x; echo "$x"\nhere\na\nb\n`,
  ],
  // A tool takes the input it looks at, and one that is given a file does not.
  ["a\nb\n", "sed 1d f 2> /dev/null; sed 1d; cat; echo end", "b\nend\n"],
  // `mapfile` takes the lines it is asked for, however its options are written.
  [
    "a\nb\nc\nd\ne\nf\n",
    `mapfile -tn 2 x; mapfile -s 1 -n1 -t y; echo "\${x[*]}, \${y[*]}"; cat`,
    "a b, d\ne\nf\n",
  ],
  // Every file in a compressed stream.
  [
    "",
    "echo a > a; echo b > b; gzip -k a b; bzip2 -k a b; cat a.gz b.gz | gunzip; cat *.bz2 | bunzip2",
    "a\nb\na\nb\n",
  ],
  // The status of `xargs`: a command that fails, asks to stop, is not found, or finds nothing itself.
  ["1\n2\n3\n", `xargs -n 1 sh -c 'echo $1; test $1 != 2' _; echo $?`, "1\n2\n3\n123\n"],
  ["1\n255\n3\n", `xargs -n 1 sh -c 'echo $1; exit $1' _; echo $?`, "1\n255\n124\n"],
  ["1\n2\n", "xargs -n 1 nope 2> f; echo $?; wc -l < f", "127\n1\n"],
  ["1\n2\n", `xargs -n 1 sh -c 'echo $1; nope' _; echo $?`, "1\n2\n123\n"],
  // Letters of options together, and `--` before a name.
  ["", "timeout -vf 5 echo a; timeout -vs KILL 5 echo b; timeout -vk5 5 echo c", "a\nb\nc\n"],
  [
    "",
    "command -pv echo; command -pV cd; command -p -- echo a",
    "echo\ncd is a shell builtin\na\n",
  ],
];
for (const [stdin, text, stdout] of CASES) {
  const want = { stdout, status: "0" };
  expect(text, [await here(text, stdin), gnu(text, stdin)], [want, want]);
}

expect(
  "a name after `--` may begin with a dash",
  await here("echo a > f; cp f ./-b; file -- f -b", ""),
  { stdout: "f: ASCII text\n-b: ASCII text\n", status: "0" },
);

// What does not work here is said, never left out in silence: the message and the status.
const REFUSED: [text: string, message: string, status: number][] = [
  ["echo {1..1000001}", "main.sh: line 1: brace expansion: too many words", 1],
  ["echo {1..1000}{1..1001}", "main.sh: line 1: brace expansion: too many words", 1],
  ["a=(1 2", "main.sh: line 1: unexpected EOF while looking for matching `)'", 2],
  ["echo ${x", "main.sh: line 1: unexpected EOF while looking for matching `}'", 2],
  [
    `t=cat; echo \${t/a/$(pwd)}`,
    `main.sh: line 1: $(...) is not supported in this \${...}: put it in a variable first`,
    1,
  ],
  [
    `declare -A m=([k]=v); k=k.c; echo "\${n:-\${m[\${k%.c}]}}"`,
    `main.sh: line 1: this key is not supported in this \${...}: put it in a variable first`,
    1,
  ],
  [
    `x=a; echo "\${n:-\${x@P}}"`,
    `main.sh: line 1: this expansion is not supported in this \${...}: put it in a variable first`,
    1,
  ],
  [
    `s=ab; echo "\${s:\${s:+1}}"`,
    `main.sh: line 1: \${s:+1}: \${s:+1} is not supported here: put it in a variable first`,
    1,
  ],
  // An error names its line, and an option that is not known is named.
  ["x=1\n[ $x = 1]", "main.sh: line 2: [: missing `]'", 2],
  [
    "x=1\n[[ $x == 1 ]\necho a",
    "main.sh: line 2: unexpected EOF while looking for matching `]]'",
    2,
  ],
  [
    "x=1\nfor ((i = 0; i < 3\necho a",
    "main.sh: line 2: syntax error: unexpected end of input in for loop",
    2,
  ],
  ["x=1\nread -z x", "main.sh: line 2: read: -z: invalid option", 2],
  ["x=1\npwd -z", "main.sh: line 2: pwd: -z: invalid option", 2],
  ["x=1\ncommand -pz", "main.sh: line 2: command: -z: invalid option", 2],
  ["x=1\nmapfile -z x", "main.sh: line 2: mapfile: -z: invalid option", 2],
  ["x=1\ngetopt ab", "main.sh: line 2: getopt: command not found", 127],
  ["timeout -vz 3 echo a", "timeout: invalid option -- 'z'", 125],
  ["echo a > a; file -b a", "file: invalid option -- 'b'", 1],
  ["bc <<< 1/3", "main.sh: line 1: bc: command not found", 127],
  [
    "seq 9007199254740993 9007199254740995",
    "seq: invalid floating point argument: '9007199254740993'",
    1,
  ],
  ["date -d '2026-01-31 + 1 month'", "date out of range: '2026-01-31 + 1 month'", 1],
  ["echo a > a; mv -n a b", "mv: invalid option -- 'n'", 1],
  ["echo a > a; cp -v a b", "cp: invalid option -- 'v'", 1],
  ["echo a > a; rm -i a", "rm: invalid option -- 'i'", 1],
  ["mkdir -v d", "mkdir: invalid option -- 'v'", 1],
  ["tar --skip-old-files -xf a.tar", "tar: --skip-old-files: option not supported by bashkit", 2],
  ["md5sum --strict -c a.md5", "md5sum: unrecognized option '--strict'", 1],
  ["numfmt --to=si --format=%.2f 1500", "numfmt: --format with --to is not supported", 2],
  ["echo a > a; ln a b", "ln: only symbolic links are supported: ln -s", 1],
];
for (const [text, message, status] of REFUSED) {
  const { stdout, stderr } = await produce(`${text}\n`);
  expect(
    `refused: ${text}`,
    [stdout, stderr.split("\n")[0], stderr.includes(`ended with exit status ${status}.\n`)],
    ["", message, true],
  );
}

const order = await produce("echo a; echo b >&2; echo c; nope; echo d | cat; exit 3\n");
expect(
  "the two streams come in the order written, then the status",
  [order.status, order.all],
  [
    "error",
    "a\nb\nc\nmain.sh: line 1: nope: command not found\nd\nThe script ended with exit status 3.\n",
  ],
);

// What the shell said of a line is a mark there, only a warning when the script ended well.
const marks = async (text: string) =>
  (await produce(text)).items
    .filter((i) => i.kind.includes("diagnostics"))
    .flatMap((i) => i.data as { severity: number; range: { start: object } }[])
    .map((d) => [d.severity, d.range.start]);
expect(
  "the shell's errors have their places, whatever the status",
  [await marks("echo a\nnope; echo on\n"), await marks("echo a\nnope\n")],
  [[[2, { line: 1, character: 0 }]], [[1, { line: 1, character: 0 }]]],
);
expect(
  "a character that the end cuts short is shown as one",
  (await produce("printf é | head -c 1\n")).all,
  "\ufffd",
);

const absent = await produce(
  "for c in curl wget ssh nc http; do command -v $c; $c example.org; done; (: < /dev/tcp/example.org/80) 2> /dev/null || echo closed\n",
);
expect(
  "no command reaches a network",
  [absent.stdout, absent.stderr.match(/: command not found\n/g)?.length],
  ["closed\n", 5],
);

// Playgrounds on one page share the worker, and a script that sleeps lets another run.
const sleeper = (name: string) =>
  produce(
    'read -r x; echo "$x" > "$x"; sleep 0.3; echo "$x" *; cat; nope; exit 3\n',
    "run",
    `${name}\n${name}2\n`,
    { name },
  );
const both = await Promise.all([sleeper("a"), sleeper("b")]);
expect(
  "two scripts at once each have their own input, files, messages and status",
  both.map((ran) => [ran.all, ran.kinds.length]),
  ["a", "b"].map((name) => [
    `${name} ${name}\n${name}2\nmain.sh: line 1: nope: command not found\nThe script ended with exit status 3.\n`,
    2,
  ]),
);
const stop = new AbortController();
const stopped = produce("echo a; sleep 1; while :; do :; done\n", "run", "", {
  name: "a",
  signal: stop.signal,
});
const other = produce("sleep 2; echo whole\n", "run", "", { name: "b" });
setTimeout(() => stop.abort(), 300);
const [first, second] = await Promise.allSettled([stopped, other]);
expect(
  "a Stop ends its own script, whose endless loop then never starts, and the other goes on",
  [
    first.status === "rejected" ? (first.reason as Error).name : first.value.status,
    second.status === "fulfilled" ? second.value.all : String(second.reason),
  ],
  ["AbortError", "whole\n"],
);

const deep = await produce('f() { (($1 == 0)) && echo "end" || f $(($1 - 1)); }; f 150\n');
expect("a function calls itself 150 deep", [deep.status, deep.all], ["ok", "end\n"]);
const endless = await produce("echo start; f() { f; }; f\n");
expect(
  "a function that never stops calling itself ends the run",
  [endless.status, endless.all],
  ["error", "start\nmain.sh: calls nested too deep\n"],
);
const full = await produce("x=a; while :; do x=$x$x; done\n");
expect(
  "a script that fills the memory ends the run",
  [full.status, full.all],
  ["error", "main.sh: out of memory\n"],
);
expect("and the next run is whole", (await produce("echo $((1 + 1))\n")).all, "2\n");

const many = await produce(
  "for i in {1..20000}; do :; done; echo $i; seq 150000 | tail -n 1; seq 3000 | sed ':a;N;$!ba;s/\\n/,/g' | wc -c\n",
);
expect("long ranges and streams are whole", many.all, "20000\n150000\n13893\n");

// bzip2, there and back, and each way with the real tool.
const words = "one two three\n".repeat(500);
const real = spawnSync("bzip2", ["-c"], { input: words }).stdout.toString("base64");
const zipped = await produce(
  `seq 200000 > a; cp a b; bzip2 b; ls; bunzip2 b.bz2; cmp a b && echo same
tar -cjf t.tar.bz2 a; mkdir d; tar -xjf t.tar.bz2 -C d; cmp a d/a && echo same
echo ${real} | base64 -d > real.bz2; bzcat real.bz2 | sort | uniq -c; seq 9 | bzip2 | base64 -w 0
`,
);
const lines = zipped.stdout.split("\n");
const back = spawnSync("bunzip2", ["-c"], { input: Buffer.from(lines.pop() ?? "", "base64") });
expect(
  "bzip2's files come back whole, here and from the real tool",
  [lines, back.stdout.toString()],
  [["a", "b.bz2", "same", "same", "    500 one two three"], "1\n2\n3\n4\n5\n6\n7\n8\n9\n"],
);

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

const besides = await produce("echo hi > new/b.txt\n", "run", "", {
  beside: { "data/a.csv": "1\n", "new/a.csv": "2\n" },
});
expect(
  "of the page's own files and directories, only what is new in them is shown",
  besides.items.at(-1)?.data,
  {
    label: "Files",
    kind: "directory",
    children: [
      {
        label: "new/",
        kind: "directory",
        children: [
          { label: "b.txt (3 bytes)", kind: "file", children: [{ label: "hi", kind: "line" }] },
        ],
      },
    ],
  },
);
const crowd = (await produce("touch {1000..1200}\n")).items.at(-1)?.data as {
  children: { label: string }[];
};
expect(
  "of more than 200 files, the first 200 are shown, and that there are more",
  [crowd.children.length, ...crowd.children.slice(-2).map((c) => c.label)],
  [201, "1199 (0 bytes)", "…"],
);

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

// ShellCheck follows the script into a file that is beside it, and says so of one that is not.
const uses = '. ./names.sh\nhello\necho "$name"\n. ./lib/more.sh\necho "$more"\n';
const beside = [
  { name: "names.sh", text: "name=Ada\nhello() { echo hi; }\n" },
  { name: "lib/more.sh", text: "more=1\n" },
];
const found = async (files: { name: string; text: string }[]) =>
  (
    (await lsp.diagnostics(
      lsp.open(uses, { context: { files, firstLine: 0, codeStart: 0, afterLength: 0 } }),
    )) as { code: string; range: { start: { line: number } } }[]
  ).map((d) => [d.range.start.line, d.code]);
expect("a script that sources files beside it has no finding", await found(beside), []);
expect("without them it has", await found([]), [
  [0, "SC1091"],
  [2, "SC2154"],
  [3, "SC1091"],
  [4, "SC2154"],
]);
await lsp.close();

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
