/**
 * Checks of the built package that neither the conformance kit nor the comparison with native Dart
 * makes: hidden lines, the lines of errors, what a playground lacks and how it says so, ends of all
 * kinds, runs apart from each other, and the editor's own answers. Run by the `dart-behaviour` check,
 * under Node.js in the world the sandbox frame gives a worker:
 *
 *   node languages/dart/behaviour.check.ts <package-dir>
 */
import { setTimeout as sleep } from "node:timers/promises";
import { type ProduceOptions, startPackage } from "@paidia/core/conformance";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const pkg = await startPackage(dir, { roles: ["outputs"], variant: 0 });

interface Given extends ProduceOptions {
  /** How many lines of the text are the page's own, before the reader's. */
  firstLine?: number;
}

let opened = 0;

async function produce(text: string, { firstLine = 0, ...how }: Given = {}) {
  const uri = `playground:///run/${opened++}.dart`;
  pkg.open(text, { uri });
  try {
    return await pkg.produce(
      {
        output: "run",
        textDocument: { uri, text, firstLine },
        trigger: "run",
      },
      { timeoutMs: 60_000, ...how },
    );
  } finally {
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
  }
}

/** The status of a run, what each stream got, and the marks, each a line and its message. */
async function run(text: string, given?: Given): Promise<string> {
  const result = await produce(text, given);
  const shown = [result.status as string];
  let last: string | undefined;
  for (const { kind, data } of result.items) {
    if (kind !== "text/x-ansi") {
      for (const { range, message } of data as Marked[])
        shown.push(`mark ${range.start.line + 1}:${range.start.character + 1} ${message}`);
      last = undefined;
      continue;
    }
    const { stream, text } = data as { stream: string; text: string };
    if (stream === last) shown.push(`${shown.pop()}${text}`);
    else shown.push(stream === "stderr" ? `! ${text}` : text);
    last = stream;
  }
  return shown.join("\n");
}

interface Marked {
  range: { start: { line: number; character: number } };
  severity?: number;
  message: string;
}

let failed = 0;
function expect(name: string, got: string, want: string | RegExp) {
  if (typeof want === "string" ? got === want : want.test(got)) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}:\n${got}\n--- wanted\n${want}`);
  }
}

const HIDDEN = 'int twice(int x) => 2 * x;\nvoid check(bool b) { if (!b) throw "no"; }\n';

expect(
  "lines count from the reader's first, and a hidden one is the setup's",
  await run(`${HIDDEN}void main() {\n  print(StackTrace.current);\n  check(false);\n}\n`, {
    firstLine: 2,
  }),
  [
    "error",
    "#0      main (main.dart:2:20)\n\n",
    "! Unhandled exception:\nno\n#0      check (setup.dart:2:30)\n#1      main (main.dart:3:3)\n",
    "mark 5:3 no",
  ].join("\n"),
);
expect(
  "a name of the hidden lines is there, and its wrong use is marked in the reader's",
  await run(`${HIDDEN}void main() {\n  print(twice(4));\n  print(twice("a"));\n}\n`, {
    firstLine: 2,
  }),
  "error\nmark 5:15 The argument type 'String' can't be assigned to the parameter type 'int'.",
);
expect(
  "an error in a function given to a library has the program's calls only",
  await run(
    "class Box {\n  int half(int n) => n.isOdd ? throw ArgumentError.value(n) : n ~/ 2;\n}\nvoid main() {\n  final box = Box();\n  print([2, 3].map(box.half).toList());\n}\n",
  ),
  "error\n! Unhandled exception:\nInvalid argument: 3\n#0      Box.half (main.dart:2:32)\n#1      main (main.dart:6:30)\n\nmark 2:3 Invalid argument: 3",
);
expect(
  "a program without `main` is told so",
  await run("void f() {}\n"),
  /^error\nmark 1:1 .*No 'main' method found/,
);
expect(
  "a package that is not there is named, with what there is",
  await run("import 'package:http/http.dart';\nvoid main() {}\n"),
  "error\nmark 1:8 Not found: 'package:http/http.dart'\nA playground has no packages from pub.dev.",
);
for (const [what, text, want] of [
  [
    "a second isolate",
    "import 'dart:isolate';\nvoid main() => Isolate.run(() => 1);\n",
    /one isolate/,
  ],
  [
    "the network",
    "import 'dart:io';\nvoid main() async {\n  await HttpClient().getUrl(Uri.parse('http://localhost'));\n}\n",
    /no network/,
  ],
  [
    "another program",
    "import 'dart:io';\nvoid main() => Process.runSync('ls', []);\n",
    /cannot start another/,
  ],
  ["compression", "import 'dart:io';\nvoid main() => gzip.encode([1]);\n", /Compression/],
  [
    "a library of the browser",
    "import 'dart:js_interop';\nvoid main() {}\n",
    /'dart:js_interop' is not available/,
  ],
  [
    "a stack as deep as a computer's",
    "int f(int n) => n == 0 ? 0 : 1 + f(n - 1);\nvoid main() {\n  print(f(5000));\n  print(f(10000000));\n}\n",
    /^error\n5000\n\n! Unhandled exception:\nStack Overflow\n#0 {6}f \(main\.dart:1:\d+\)[\s\S]*\n\.\.\.\n[\s\S]*less stack/,
  ],
  [
    "the environment, but to a constant",
    "void main() => print(String.fromEnvironment('a'));\n",
    /only a constant/,
  ],
] as const)
  expect(`what is missing is told: ${what}`, await run(text), want);
expect(
  "an expression too deep for the compiler is told, and a program that waits for it compiles",
  (
    await Promise.all([
      run(`void main() {\n  var x = 1;\n  print(x${" + x".repeat(20_000)});\n}\n`),
      run("void main() => print(1);\n"),
    ])
  ).join("; "),
  "error\nmark 1:1 Dart's compiler failed: the program is nested too deep for this browser's stack; ok\n1\n",
);
expect(
  "`exit` ends the program at once, whatever it catches and waits for",
  await run(
    "import 'dart:io';\nimport 'dart:async';\nvoid main() {\n  Timer(Duration(seconds: 50), () => print('never'));\n  stdout.write('end');\n  try {\n    exit(259);\n  } catch (e) {\n    print(e);\n  } finally {\n    print('finally');\n  }\n}\n",
  ),
  "error\nend\n! The program ended with exit status 3.\n",
);
expect(
  "a text in pieces of a character is whole",
  await run(
    "import 'dart:io';\nvoid main() {\n  stdout.add([0xf0, 0x9f]);\n  stdout.add([0x91, 0x8d, 10]);\n}\n",
  ),
  "ok\n\u{1f44d}\n",
);
expect(
  "a program's address is a directory, as on a computer, and an error of a file has its calls only",
  await run(
    "import 'dart:io';\nvoid main() {\n  print(Uri.base);\n  File('a').readAsStringSync();\n}\n",
  ),
  /^error\nfile:\/\/\/\n\n! Unhandled exception:\n.*\n#0 {6}main \(main\.dart:4:13\)\n\nmark 4:3 /,
);
expect(
  "the packages that hold the files are not the program's to import",
  await run("import 'dart:io';\nimport 'package:path/path.dart';\nvoid main() => File('a');\n"),
  /^error\nmark 2:8 Not found: 'package:path\/path\.dart'/,
);
expect(
  "the names of calls are Dart's: of an extension without a name, and of a mixin",
  await run(
    "extension on int {\n  void ex() => print(StackTrace.current);\n}\nmixin M {\n  void mm() => 1.ex();\n}\nclass A with M {}\nvoid main() => A().mm();\n",
  ),
  "ok\n#0      _extension#0.ex (main.dart:2:33)\n#1      M.mm (main.dart:5:18)\n#2      main (main.dart:8:20)\n\n",
);
expect(
  "the files of a run are gone in the next, and its version is Dart's",
  [
    await run("import 'dart:io';\nvoid main() => File('a').writeAsStringSync('x');\n"),
    await run(
      "import 'dart:io';\nvoid main() => print([File('a').existsSync(), Platform.version.startsWith('3.')]);\n",
    ),
  ].join("; "),
  "ok; ok\n[false, true]\n",
);

// Past its first writes the text of a program is gathered. All of it is there before a wait.
const lines = "  for (var i = 0; i < 1500; i++) {\n    print(i);\n  }\n";
const waits = await produce(
  `import 'dart:io';\nvoid main() async {\n${lines}  print('one');\n  await Future.delayed(const Duration(milliseconds: 300));\n  print('two');\n${lines}  print('three');\n  sleep(const Duration(milliseconds: 300));\n  print('four');\n}\n`,
);
expect(
  "what a program wrote is shown before it waits or sleeps",
  waits.items
    .flatMap(({ data }) => (data as { text: string }).text.match(/[a-z]+/g)?.join("+") ?? [])
    .join(" "),
  "one two three four",
);
let messages = 0;
const turns = await produce(
  "import 'dart:io';\nvoid main() {\n  for (var i = 0; i < 5000; i++) {\n    stdout.write('o');\n    stderr.write('e');\n  }\n}\n",
  { onItems: () => void messages++ },
);
expect(
  "streams that take turns keep their order, in few messages",
  `${turns.items.map(({ data }) => (data as { text: string }).text).join("") === "oe".repeat(5000)} ${messages < 2000 || messages}`,
  "true true",
);

/** Whether nothing computes any more, in the workers either, by the processor time of them all. */
async function idle(): Promise<boolean> {
  for (let tries = 0; tries < 40; tries++) {
    const before = process.cpuUsage();
    await sleep(500);
    const { user, system } = process.cpuUsage(before);
    if (user + system < 50_000) return true;
  }
  return false;
}
/** Stops a program that never ends: once it runs, or while it is compiled. */
async function stopped(running: boolean): Promise<string> {
  const stop = new AbortController();
  const run = produce("void main() {\n  print('on');\n  while (true) {}\n}\n", {
    signal: stop.signal,
    onItems: () => stop.abort(),
  }).then(
    ({ status }) => status,
    () => "stopped",
  );
  if (!running) setTimeout(() => stop.abort(), 100);
  return run;
}
for (const running of [true, false])
  expect(
    `a program without end is over once it is stopped${running ? "" : " in the compiler"}, and the next one runs`,
    `${await stopped(running)}; ${await run("void main() => print('next');\n")}; ${await idle()}`,
    "stopped; ok\nnext\n; true",
  );

// Two playgrounds on one worker: each gets its own.
const both = await Promise.all(
  ["a", "b"].map((name) =>
    run(
      `void main() async {\n  for (var i = 0; i < 3; i++) {\n    await Future.delayed(Duration(milliseconds: 5));\n    print('${name}$i');\n  }\n}\n`,
    ),
  ),
);
expect("two programs at once keep apart", both.join("; "), "ok\na0\na1\na2\n; ok\nb0\nb1\nb2\n");

const editor = await startPackage(dir, { roles: ["lsp"], variant: 0 });
// A page may open its first document long after the server has looked for some.
await sleep(1000);

/** What the editor marks: each problem's severity, place and message. */
async function marks(text: string): Promise<string> {
  const uri = `playground:///check/${opened++}.dart`;
  editor.open(text, { uri });
  const found = (await editor.diagnostics(uri)) as Marked[];
  editor.notify("textDocument/didClose", { textDocument: { uri } });
  return found
    .map(
      ({ message, range, severity }) =>
        `${severity} ${range.start.line + 1}:${range.start.character + 1} ${message.split("\n")[0]}`,
    )
    .join("\n");
}
expect("a text without problems has none", await marks("void main() => print(1);\n"), "");
expect(
  "a library of the browser is not known to the editor either",
  await marks("import 'dart:html';\nvoid main() {}\n"),
  /^1 1:8 Target of URI doesn't exist: 'dart:html'/,
);

const uri = "playground:///edit/main.dart";
const other = "playground:///edit/other.dart";
const text = "import 'dart:io';\nint  area(int w,int h)=>w*h;\nvoid main() => print(area(2, 3));\n";
editor.open("int areaOfAnother = 1;\nvoid main() {\n  final n = 2;\n  print(n);\n}\n", {
  uri: other,
});
editor.open(text, { uri });
await editor.diagnostics(uri);
const at = (line: number, character: number) => ({
  textDocument: { uri },
  position: { line, character },
});
const ask = async (method: string, params: object) =>
  JSON.stringify(await editor.request(method, params));

expect(
  "the text is formatted as `dart format` does",
  await ask("textDocument/formatting", {
    textDocument: { uri },
    options: { tabSize: 2, insertSpaces: true },
  }),
  /"newText"/,
);
expect(
  "a rename changes the definition and its uses, in this document only",
  await ask("textDocument/rename", { ...at(1, 6), newName: "size" }),
  new RegExp(`^(?=(?:.*?"newText":"size"){2}).*${uri}`),
);
expect(
  "an unused import has a quick fix",
  await ask("textDocument/codeAction", {
    textDocument: { uri },
    range: { start: { line: 0, character: 8 }, end: { line: 0, character: 8 } },
    context: { diagnostics: [] },
  }),
  /Remove unused import/,
);
expect(
  "a definition in Dart's libraries is outside the documents",
  await ask("textDocument/definition", at(2, 16)),
  /playground:\/\/outside\//,
);
expect(
  "the types that the code leaves out are shown, the names of parameters are not",
  await ask("textDocument/inlayHint", {
    textDocument: { uri: other },
    range: { start: { line: 0, character: 0 }, end: { line: 5, character: 0 } },
  }),
  /^(?!.*"object:).*"int"/,
);
const completions = (await editor.request("textDocument/completion", at(2, 23))) as {
  items: { label: string }[];
};
const labels = completions.items.map(({ label }) => label).filter((label) => /^area/.test(label));
expect("completion offers nothing of another document", labels.join(" "), /^area\S*$/);

// A name that only another document declares.
const uses = "playground:///edit/uses.dart";
editor.open("void main() => print(area(2, 3));\n", { uri: uses });
await editor.diagnostics(uses);
const place = { line: 0, character: 22 };
const fixes = (await editor.request("textDocument/codeAction", {
  textDocument: { uri: uses },
  range: { start: place, end: place },
  context: { diagnostics: [] },
})) as { title: string }[];
expect(
  "a quick fix for a name offers no other document",
  fixes.map(({ title }) => title).join("\n"),
  /^(?=.*Create function 'area')(?!.*\bp\d+\/)/s,
);

// A text that overflows the server's stack, beside one that does not.
const deep = "playground:///edit/deep.dart";
editor.open(`int f(int x) => x${" + x".repeat(20_000)};\nvoid main() => f(1);\n`, { uri: deep });
const asked = ask("textDocument/hover", at(1, 6)).catch(String);
expect(
  "a text too deep for the language server is told",
  JSON.stringify(await editor.diagnostics(deep)),
  /Dart's language server failed: the program is nested too deep for this browser's stack/,
);
await asked;
expect(
  "the other documents have their answers after it",
  await ask("textDocument/hover", at(1, 6)),
  /int area\(int w, int h\)/,
);
editor.notify("textDocument/didChange", {
  textDocument: { uri: deep, version: 2 },
  contentChanges: [{ text: "int f(int x) => y;\n" }],
});
// The kit's answer is the latest list, which may still be the one before the change.
const isNew = async () => /Undefined name 'y'/.test(JSON.stringify(await editor.diagnostics(deep)));
for (let waited = 0; waited < 600 && !(await isNew()); waited++) await sleep(50);
expect("and that text too, once it has changed", String(await isNew()), "true");

await Promise.all([pkg.close(), editor.close()]);
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
