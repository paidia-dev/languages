/**
 * Checks of the built package that the conformance kit does not make: a drawing, the reader's
 * input, an error with its place and calls, programs without an end, and an editor that runs
 * nothing, under Node.js in the world the sandbox frame gives a worker. Then jslogo's own tests
 * on the patched script with the package's canvas (drawing.ts), except those that look at pixels,
 * which Node.js has not; the words of each test's program are also read by tokens.ts and
 * compared. Run by the `logo-behaviour` check:
 *
 *   node languages/logo/behaviour.check.ts <package-dir> <jslogo's files>
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { runInThisContext } from "node:vm";
import { startPackage } from "@paidia/core/conformance";
import type { Manifest } from "@paidia/protocol";
import { lateLines } from "../late-lines.check.ts";
import { Drawing } from "./drawing.ts";
import { loadLogo, type Statements, type Stream } from "./interpreter.ts";
import { inside, type Token, tokenize } from "./tokens.ts";

const [dir, jslogo] = process.argv.slice(2);
if (!dir || !jslogo) throw new Error("usage: behaviour.check.ts <package-dir> <jslogo's files>");

let failed = 0;
function expect(name: string, got: unknown, want: unknown) {
  const same = want instanceof RegExp ? want.test(String(got)) : isDeepStrictEqual(got, want);
  if (same) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}: ${JSON.stringify(got)}, wanted ${want}`);
  }
}

type Package = Awaited<ReturnType<typeof startPackage>>;
const pkg = await startPackage(dir, { variant: 0 });

let documents = 0;
async function run(
  text: string,
  { firstLine = 0, ...given }: { stdin?: string; firstLine?: number } = {},
  by: Package = pkg,
) {
  const uri = by.open(text, { uri: `playground:///check/${documents++}.logo` });
  const result = await by.produce(
    {
      output: "run",
      textDocument: { uri, text, firstLine },
      trigger: "run",
      ...given,
    },
    { timeoutMs: 60_000 },
  );
  by.notify("textDocument/didClose", { textDocument: { uri } });
  return {
    status: result.status,
    text: result.items
      .filter((i) => i.kind === "text/x-ansi")
      .map((i) => (i.data as { text: string }).text)
      .join(""),
    drawing: result.items.find((i) => i.kind === "image/svg+xml")?.data as string | undefined,
  };
}

const drawn = await run(
  'setpencolor "red\nforward 50 right 90 forward 50\nhideturtle\nprint pos\n',
);
expect("what is printed", drawn.text, "50 50\n");
expect(
  "one line for joined steps",
  drawn.drawing,
  /<path fill="none" stroke="red" stroke-width="1" d="M300 300L300 250L350 250"\/><\/svg>$/,
);
expect("no drawing without a turtle", (await run("print 1\n")).drawing, undefined);
expect(
  "lines of input reach the program",
  (await run("print readlist\nprint readword\nprint count readlist\n", { stdin: "a b\nc d\n" }))
    .text,
  "a b\nc d\n0\n",
);
expect(
  "a setup's procedures, and lines counted from the program's own",
  (await run("to greet\nprint 1\nend\n\ngreet\nto f\n  greet 3\nend\nf\n", { firstLine: 4 })).text,
  "1\n1\nmain.logo:3:9: Don't know what to do with 3\n  in f, called at main.logo:5:1\n",
);
expect(
  "and from the first the reader sees",
  (await run("to f\n  nope\nend\nto g\nf\nend\ng\n", { firstLine: 3 })).text,
  "setup.logo:2:3: Don't know how to NOPE\n  in f, called at main.logo:2:1\n  in g, called at main.logo:4:1\n",
);
expect(
  "the palette's colours in the text",
  (
    await run(
      'print 1 settextcolor "Red print 2 settextcolor [9 9 9] type 3 settextcolor "constructor type 4\n',
    )
  ).text,
  "1\n\u001b[31m2\n\u001b[39m34",
);
expect(
  "a step too far to go round the canvas",
  (await run("setxy 1e300 1\n")).text,
  "main.logo:1:1: A turtle cannot go as far as 1e+300\n",
);
expect(
  "one that printed much and then computes shows each line as it prints it",
  await lateLines(
    pkg,
    [
      "repeat 600 [print repcount]",
      'repeat 500000 [make "i 1]',
      'print "step',
      'print "loss',
      'forever [make "i 1]',
    ].join("\n"),
    600,
  ),
  "step loss",
);
const long = 'right 90 forward 100 repeat 20000 [make "i 1] print pos\n';
const alone = await run(long);
const [beside] = await Promise.all([run(long), run("back 50\n")]);
expect("a run draws its own turtle beside another", beside, alone);
const deep = await run("to f :x\n  forward 1 right :x f :x\nend\nf 1\n");
expect(
  "recursion without an end",
  deep.text,
  /^main\.logo:2:22: Too many calls inside each other: .* 20,000 deep\. /,
);
const unhandled: unknown[] = [];
process.on("unhandledRejection", (error) => unhandled.push(error));
expect(
  "also where the call comes first",
  (await run("to f\nf\nend\nf\n")).text,
  /^main\.logo:2:1: Too many calls inside each other: /,
);
await new Promise((resolve) => setTimeout(resolve, 20));
expect("and nothing is thrown unhandled", unhandled, []);
for (const [text, message] of [
  ["forward\n", "1:1: Not enough inputs for FORWARD"],
  ["to sq :n\noutput :n * :n\nend\nprint sq\n", "4:7: Not enough inputs for SQ"],
  ["repeat 2 [print 1 +]\n", "1:19: Not enough inputs for +"],
  ["print 1\nrepeat 4 [fd 10 rt 90\nprint 1\n", "2:10: Expected ']'"],
] as const)
  expect(message, (await run(text)).text, `main.logo:${message}\n`);
expect("its drawing is shown", deep.drawing !== undefined, true);

// Programs without an end, on a copy of the package that lets one run for half a second.
const copy = await mkdtemp(join(tmpdir(), "logo-"));
const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
const config = JSON.stringify({
  ...(JSON.parse(await readFile(join(dir, "config.json"), "utf8")) as object),
  limitMs: 500,
});
for (const file of manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files))) {
  const to = join(copy, file.path);
  await mkdir(dirname(to), { recursive: true });
  if (file.path !== "config.json") await writeFile(to, await readFile(join(dir, file.path)));
  else {
    await writeFile(to, config);
    file.hash = createHash("sha256").update(config).digest("hex");
    file.bytes = config.length;
  }
}
await writeFile(join(copy, "manifest.json"), JSON.stringify(manifest));
const short = await startPackage(copy, { roles: ["outputs"], variant: 0 });
const LIMIT = "Stopped after 0.5 seconds, as long as this page lets a program run.\n";
const forever = await run("forever [forward 1 right 1]\n", {}, short);
expect("FOREVER is stopped", forever.text, LIMIT);
expect("and its drawing is shown", forever.drawing !== undefined, true);
for (const loop of ["forever []", "while [1 = 1] []"])
  expect(`${loop} is stopped`, (await run(`type "a ${loop}\n`, {}, short)).text, `a${LIMIT}`);
expect(
  "also in a setup",
  (await run("forever []\nprint 1\n", { firstLine: 1 }, short)).text,
  LIMIT,
);
await short.close();

const uri = pkg.open("forever [forward 1 right 1]\nto f\n  forward side\nend\n");
expect(
  "the editor runs nothing, and reads a procedure's body",
  (await pkg.diagnostics(uri)).map((d) => [d.range.start.line, d.message]),
  [[2, "Don't know how to SIDE"]],
);
await pkg.close();

// jslogo's own tests, on the little of QUnit that they use.

interface Assert {
  async(): () => void;
  expect(count: number): void;
  ok(value: unknown, message?: string): void;
  equal(got: unknown, want: unknown, message?: string): void;
  strictEqual(got: unknown, want: unknown, message?: string): void;
  deepEqual(got: unknown, want: unknown, message?: string): void;
  pushResult(result: {
    result: boolean;
    actual: unknown;
    expected: unknown;
    message: string;
  }): void;
}
type Test = (this: object, t: Assert) => unknown;

/** What a test reads of the picture: nothing here. */
const NO_PIXEL = "no pixel";
class Canvas extends Drawing {
  override getImageData(): ImageData {
    return { data: [NO_PIXEL] } as unknown as ImageData;
  }
  override putImageData(): void {}
  override floodFill(): void {}
}

const script = await readFile(join(jslogo, "jslogo.js"), "utf8");
const scope = globalThis as unknown as {
  self: unknown;
  importScripts: () => void;
  LogoInterpreter: unknown;
  document: unknown;
  QUnit: unknown;
};
scope.self = globalThis;
scope.importScripts = () => runInThisContext(script);
const { LogoInterpreter } = loadLogo();

const texts = new Set<string>();
scope.LogoInterpreter = class {
  constructor(...parameters: ConstructorParameters<typeof LogoInterpreter>) {
    const logo = new LogoInterpreter(...parameters);
    const run = logo.run;
    logo.run = (text, options) => {
      texts.add(text);
      return run(text, options);
    };
    // biome-ignore lint/correctness/noConstructorReturn: the interpreter itself, listened to
    return logo;
  }
};
const canvas = {
  width: 300,
  height: 300,
  getContext: () => new Canvas(300, 300),
};
scope.document = { getElementById: () => canvas };

const tests: { name: string; test: Test }[] = [];
let before: Test = () => {};
scope.QUnit = {
  module: (_name: string, { beforeEach }: { beforeEach: Test }) => {
    before = beforeEach;
  },
  test: (name: string, test: Test) => tests.push({ name, test }),
};
runInThisContext(await readFile(join(jslogo, "tests.js"), "utf8"));

const log = console.log;
for (const { name, test } of tests) {
  let [passed, pixels, open] = [0, 0, 0];
  const wrong: string[] = [];
  const judge = (good: boolean, got: unknown, want: unknown, message = "") => {
    if (good) passed++;
    else wrong.push(`${message}: ${String(got)}, wanted ${String(want)}`);
  };
  const assert: Assert = {
    async: () => {
      open++;
      return () => void open--;
    },
    expect: () => {},
    ok: (value, message) => judge(Boolean(value), value, true, message),
    equal: (got, want, message) => judge(String(got) === String(want), got, want, message),
    strictEqual: (got, want, message) => judge(got === want, got, want, message),
    deepEqual: (got, want, message) => {
      if (Array.isArray(got) && got[0] === NO_PIXEL) pixels++;
      // As text, where -0 is 0.
      else judge(JSON.stringify(got) === JSON.stringify(want), got, want, message);
    },
    pushResult: ({ result, actual, expected, message }) => judge(result, actual, expected, message),
  };
  const self = {};
  before.call(self, assert);
  // Some log what they do.
  console.log = () => {};
  await test.call(self, assert);
  while (open > 0) await new Promise((resolve) => setTimeout(resolve, 5));
  console.log = log;
  for (const message of wrong) console.log(`     ${message}`);
  expect(`jslogo's ${name}: ${passed} passed, ${pixels} on pixels not made`, wrong.length, 0);
}

/** The words of a program as jslogo reads them, or none where it finds an error. */
async function read(text: string): Promise<Statements | undefined> {
  const logo = new LogoInterpreter({}, {} as Stream);
  let words: Statements | undefined;
  logo.execute = async (statements) => {
    words = statements;
  };
  await logo.run(text).catch(() => {});
  return words;
}
/** A list as text: jslogo runs one by reading it again. */
const written = (word: unknown): string => {
  if (Array.isArray(word)) return `[${word.map(written).join(" ")}]`;
  return typeof word === "object" ? "{}" : String(word);
};
/** Whether tokens.ts reads the same words, also in lists; of an array only that there is one. */
async function same(words: Statements, text: string, tokens: Token[]): Promise<boolean> {
  if (words.length !== tokens.length) return false;
  for (const [i, word] of words.entries()) {
    const token = tokens[i] as Token;
    if (!Array.isArray(word)) {
      if (token.kind !== (typeof word === "object" ? "array" : "word")) return false;
      if (token.kind === "word" && token.text !== String(word)) return false;
      continue;
    }
    if (token.kind !== "list") return false;
    // In a list jslogo keeps a backslash, and escapes it once more to run the list.
    if (/[\\;]/.test(text.slice(token.start, token.end))) continue;
    const inner = await read(word.map(written).join(" "));
    if (inner && !(await same(inner, text, inside(text, token)))) return false;
  }
  return true;
}
let agreed = 0;
for (const text of texts) {
  const words = await read(text);
  const { tokens, unmatched } = tokenize(text);
  if (words ? !unmatched && (await same(words, text, tokens)) : unmatched) agreed++;
  else console.log(`     the words of ${text}: ${JSON.stringify(tokens.map((t) => t.text))}`);
}
expect("tokens.ts reads each program of the tests as jslogo does", agreed, texts.size);

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
process.exit(0);
