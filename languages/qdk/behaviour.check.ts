/**
 * What the OpenQASM or the Q# package does beside the examples and the conformance kit's cases: the shots,
 * the noise and the seed, the circuit's two forms, the steps of a program, how one
 * that fails says where, lines the reader does not see, a state on a page that does not know the kind, and the
 * editor's other answers. Run by the
 * `openqasm-behaviour` and `qsharp-behaviour` checks, under Node.js in the world the sandbox frame gives a
 * worker:
 *
 *   node languages/qdk/behaviour.check.ts <openqasm|qsharp> <package-dir>
 */
import { itemsToText, startPackage } from "@paidia/core/conformance";
import { type Item, TRACE_KIND } from "@paidia/protocol";

const [id, dir] = process.argv.slice(2);
if (!dir || (id !== "openqasm" && id !== "qsharp"))
  throw new Error("usage: behaviour.check.ts <openqasm|qsharp> <package-dir>");

let failed = 0;
function expect(name: string, got: string, want: string | RegExp) {
  if (typeof want === "string" ? got === want : want.test(got)) return console.log(`ok   ${name}`);
  failed++;
  console.log(`FAIL ${name}: wanted ${want}, got\n${got}`);
}

const pkg = await startPackage(dir, { variant: 0 });
/** For a page that knows no state of a program. */
const plain = await startPackage(dir, { variant: 0, kinds: ["text/plain", TRACE_KIND] });

interface Given {
  options?: Record<string, string>;
  args?: unknown;
  /** Lines before the reader's. */
  setup?: string;
  /** The package for another page. */
  on?: typeof pkg;
}
async function items(
  text: string,
  output: string,
  { options, args, setup = "", on = pkg }: Given = {},
) {
  const firstLine = setup.split("\n").length - 1;
  const uri = on.open(setup + text, {
    context: { firstLine, codeStart: setup.length, afterLength: 0, files: [] },
  });
  const shown: Item[] = [];
  const asked = { textDocument: { uri }, output, trigger: "run" as const };
  const { status, items: rest } = await on.produce(
    { ...asked, ...(options ? { options } : {}), ...(args ? { args } : {}) },
    { onItems: (some) => shown.push(...some) },
  );
  return { status, items: rest.length > 0 ? [...new Set([...shown, ...rest])] : shown };
}
const show = async (...given: Parameters<typeof items>) => {
  const { status, items: all } = await items(...given);
  return `${status}\n${itemsToText(all)}`;
};
const drawing = async (...given: Parameters<typeof items>) =>
  (await items(...given)).items.find((item) => item.kind === "image/svg+xml")?.data as string;

if (id === "openqasm") {
  const HEAD = 'include "stdgates.inc";\n';
  const FLIP = `${HEAD}qubit q;\nx q;\nbit c = measure q;\n`;
  const TOSS = `${HEAD}qubit[4] q;\nh q;\nbit[4] c = measure q;\n`;

  expect("one shot shows its result", await show(FLIP, "run", { args: { shots: 1 } }), "ok\nOne\n");
  expect(
    "without noise a flip is certain, and with it not",
    `${await show(FLIP, "run")}${await show(FLIP, "run", { args: { noise: 5 } })}`,
    /^ok\nThe results of 100 runs\nOne 100 % \(100\)\nok\nThe results of 100 runs\nOne 9\d % \(9\d\)\nZero \d % /,
  );
  const [first, again, other] = [
    await show(TOSS, "run"),
    await show(TOSS, "run"),
    await show(TOSS, "run", { args: { seed: 7 } }),
  ];
  expect("the same results each time", `${first === again}`, "true");
  expect("others from another seed", `${first === other}`, "false");
  const fresh = { args: { seed: 0, shots: 1000 } };
  const [once, twice] = [await show(TOSS, "run", fresh), await show(TOSS, "run", fresh)];
  expect(
    "new ones each time with the seed 0, of as many runs as asked for",
    `${once === twice} ${twice}`,
    /^false ok\nThe results of 1000 runs\n\|0000⟩ /,
  );
  expect(
    "each register of a result is a state",
    await show(
      `${HEAD}qubit[4] q;\nbit[2] a = measure q[0:1];\nx q;\nbit[2] b = measure q[2:3];\n`,
      "run",
    ),
    "ok\nThe results of 100 runs\n(|00⟩, |11⟩) 100 % (100)\n",
  );
  expect(
    "of many results the most likely",
    await show(TOSS.replaceAll("4", "7"), "run"),
    /These are the 16 most likely of \d+\.\n$/,
  );

  const large = `${HEAD}qubit[20] q;\nfor int k in [1:3] {\n  rx(0.3 * k) q;\n  for int i in [0:18] { cx q[i], q[i + 1]; }\n}\nbit[20] c = measure q;\n`;
  expect(
    "of runs that take long as many as fit into the time",
    await show(large, "run", { args: { shots: 10_000 } }),
    /^ok\n[\s\S]*The time was enough for \d+ of the 10000 runs\.\n$/,
  );
  expect(
    "a program that asks for a value",
    await show(`${HEAD}input float a;\nqubit q;\nrx(a) q;\n`, "run"),
    "error\nThe program declares an `input`, and nothing here gives it a value.\n",
  );

  const CALL = `${HEAD}gate twice a { h a; h a; }\nqubit q;\ntwice q;\nz q;\n`;
  const drawn = async (boxes: string) =>
    [...(await drawing(CALL, "circuit", { options: { boxes } })).matchAll(/>(H|Z|twice)</g)]
      .map(([, gate]) => gate)
      .join(" ");
  expect(
    "a circuit's gates in their box, or the box alone",
    `${await drawn("open")}; ${await drawn("closed")}`,
    "H H twice Z; twice Z",
  );
  const [circuit] = (await items(CALL, "circuit")).items;
  const lines = CALL.split("\n");
  expect(
    "each gate and each box leads to its statement",
    (circuit?.areas ?? [])
      .map(({ label, ranges: [at] }) => {
        const [line = "", from, to] = at
          ? [lines[at.start.line], at.start.character, at.end.character]
          : [];
        return `${label}: ${line.slice(from, to)}`;
      })
      .join(" "),
    "twice on qubit 0: twice q; H on qubit 0: h a; H on qubit 0: h a; Z on qubit 0: z q;",
  );
  expect(
    "a table has the gates that a closed box hides",
    await show(CALL, "circuit", { options: { boxes: "closed" } }),
    "ok\nA circuit of 1 qubit.\ntwice on qubit 0\nZ on qubit 0\nGate\tQubits\tControlled by\nH\t0\t\nH\t0\t\nZ\t0\t\n",
  );
  const ASKS = `${HEAD}qubit[3] q;\nbit c = measure q[0];\nif (c) { cx q[0], q[1]; }\nfor int i in [1:9] { h q[2]; }\n`;
  expect(
    "a circuit in words: the turns of a loop that are not drawn, and what an `if` asks",
    await show(ASKS, "circuit"),
    /\n\(3\) on qubit 2\nH on qubit 2\nturns that are left out\n\(9\) on qubit 2\nH on qubit 2\nif: .* on qubit 0 and qubit 1, controlled by the result of qubit 0\nX on qubit 1, controlled by qubit 0 and the result of qubit 0\n$/,
  );
  const loop = `${HEAD}qubit q;\nwhile (true) { h q; }\n`;
  const { items: trace } = await items(loop, "steps");
  const { steps, more } = (trace[0]?.data ?? {}) as {
    steps: { title: string; range: unknown }[];
    more: true;
  };
  expect(
    "a program without an end has the first steps",
    `${steps.length} ${more} ${JSON.stringify(steps[1])}`,
    /^500 true \{"title":"while \(true\) \{ h q; \}","range":\{"start":\{"line":2,"character":0\}/,
  );
  expect(
    "a step has the state and what of it changed, the last one too",
    await show(`${HEAD}qubit q;\ny q;\nqubit[3] r;\ny r[2];`, "steps"),
    /: y q;\nAmplitudes\n\|0⟩: 0, was 1\n\|1⟩: i, was 0\nChances\n\|0⟩: 0 %, was 100 %\n\|1⟩: 100 %, was 0 %\n.*\nAmplitudes\n\|1000⟩: i, new\nChances\n\|1000⟩: 100 %, new\n.*\nAmplitudes\n\|1001⟩: -1, was 0\nChances\n\|1001⟩: 100 %, was 0 %\n$/,
  );
  expect(
    "a page that knows no state has it as text in each step",
    await show(`${HEAD}qubit q;\ny q;`, "steps", { on: plain }),
    /: y q;\n\|0⟩ = 0\n\|1⟩ = i\n\|0⟩ = 0 %\n\|1⟩ = 100 %\n$/,
  );
  expect(
    "of many amplitudes the most likely",
    await show(`${HEAD}qubit[6] q;\nh q;`, "steps"),
    /\|001111⟩: 1\.6 %, was 0 %\nThese are the 16 most likely of 64\.\n$/,
  );
} else {
  const program = (body: string) => `operation Main() : Unit {\n${body}\n}\n`;
  expect("a program without a result", await show(program('Message("hi");'), "run"), "ok\nhi\n");
  expect(
    "runs that end with an error are counted beside the others",
    await show(
      "operation Main() : Result {\n    use q = Qubit();\n    H(q);\n    M(q)\n}\n",
      "run",
    ),
    /^error\nThe results of 100 runs\nerror \d+ % .*\nZero \d+ % .*\n2:5 error: Qubit0 released while not in /,
  );
  expect(
    "an error in the library is shown at the reader's call",
    await show(program('Std.Diagnostics.Fact(1 == 2, "one is not two");'), "run", {
      setup: "function Hidden() : Int { 3 }\n",
    }),
    /^error\n3:1 error: one is not two\n$/,
  );
  expect(
    "a program without an operation to start with",
    await show("function Two() : Int { 2 }\n", "run"),
    /^error\nentry point not found\n\nhelp: a single callable/,
  );
  expect(
    "a matrix",
    await show(program("Std.Diagnostics.DumpOperation(1, qs => S(qs[0]));"), "run"),
    /^ok\n\t\|0⟩\t\|1⟩\n\|0⟩\t1\t0\n\|1⟩\t0\ti\n$/,
  );
  expect(
    "a page that knows no state has a dumped one as text",
    await show(program("use q = Qubit(); Std.Diagnostics.DumpMachine();"), "run", { on: plain }),
    "ok\n|0⟩ = 1\n|1⟩ = 0\n|0⟩ = 100 %\n|1⟩ = 0 %\n",
  );
  expect(
    "a program that no machine can run has the circuit of one run",
    await show(
      "operation Main() : Int {\n    use q = Qubit();\n    H(q);\n    mutable n = 0;\n    if MResetZ(q) == One { set n += 1; }\n    let all = [0, size = n + 1];\n    Length(all)\n}\n",
      "circuit",
    ),
    /^ok\nThis is the circuit of one run\.\nA circuit of 1 qubit\.\nH on qubit 0\n/,
  );

  const uri = pkg.open(
    'operation Two() : Int { 1+1 }\noperation Main() : Unit { use q = Qubit(); Reset(q); let _ = Two(); Fact(true, ""); }\n',
  );
  const ask = (method: string, params: object) =>
    pkg.request(method, { textDocument: { uri }, ...params });
  const at = (character: number, line = 1) => ({ position: { line, character } });
  expect(
    "a name is renamed at each of its places",
    JSON.stringify(await ask("textDocument/rename", { ...at(61), newName: "Three" })),
    /"newText":"Three".*"newText":"Three"/,
  );
  expect(
    "the text is formatted",
    JSON.stringify(
      await ask("textDocument/formatting", { options: { tabSize: 4, insertSpaces: true } }),
    ),
    /"newText":" "/,
  );
  expect(
    "a fix imports what is missing",
    JSON.stringify(
      await ask("textDocument/codeAction", {
        range: { start: { line: 1, character: 72 }, end: { line: 1, character: 72 } },
        context: { diagnostics: [] },
      }),
    ),
    /"title":"Import Std\.Diagnostics\.Fact","kind":"quickfix".*import Std\.Diagnostics\.Fact;/,
  );
  const place = (await ask("textDocument/definition", at(43))) as { uri: string };
  const library = (await pkg.request("workspace/textDocumentContent", { uri: place.uri })) as {
    text: string;
  };
  expect(
    "a definition in the library opens its text",
    `${place.uri} ${library.text}`,
    /^playground:\/\/outside\/Std\/Intrinsic\.qs [\s\S]*operation Reset\(qubit : Qubit\)/,
  );
  expect(
    "a call says its parameters",
    JSON.stringify(await ask("textDocument/signatureHelp", at(49))),
    /"label":"operation Reset\(qubit : Qubit\) : Unit"/,
  );
}
process.exit(failed === 0 ? 0 : 1);
