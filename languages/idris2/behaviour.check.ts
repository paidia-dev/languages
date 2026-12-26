/**
 * Checks what an Idris 2 module may do in the playground, and what the outputs and the editor say
 * of it. Run by the `idris2-behaviour` check, under Node.js in the world the sandbox frame gives
 * a worker:
 *
 *   node languages/idris2/behaviour.check.ts <package-dir>
 */
import assert from "node:assert/strict";
import { type Produced, startPackage } from "@paidia/core/conformance";
import type { Item } from "@paidia/protocol";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: behaviour.check.ts <package-dir>");

const outputs = await startPackage(dir, { roles: ["outputs"] });
const editor = await startPackage(dir, { roles: ["lsp"] });

type Place = { line: number; character: number };
type Range = { start: Place; end: Place };
type Given = { stdin?: string; argv?: string[]; firstLine?: number; range?: Range };

async function produce(
  output: string,
  text: string,
  { firstLine = 0, ...given }: Given = {},
): Promise<Produced> {
  const uri = outputs.open(text);
  const trigger = output === "run" ? "run" : "demand";
  try {
    return await outputs.produce({
      output,
      textDocument: { uri, text, firstLine },
      trigger,
      ...given,
    });
  } finally {
    outputs.notify("textDocument/didClose", { textDocument: { uri } });
  }
}

/** What a run printed on both streams, and the messages it placed: `line:column message`. */
function shown({ status, items }: Produced) {
  const text = (wanted: string) =>
    items
      .filter(({ kind }) => kind === "text/x-ansi")
      .map(({ data }) => data as { stream: string; text: string })
      .filter(({ stream }) => stream === wanted)
      .map(({ text }) => text)
      .join("");
  const places = items
    .filter(({ kind }) => kind === "application/vnd.playground.diagnostics+json")
    .flatMap(({ data }) => data as { range: Range; message: string }[])
    .map(({ range: { start }, message }) => `${start.line + 1}:${start.character + 1} ${message}`);
  return { status, out: text("stdout"), err: text("stderr"), places };
}

const run = async (text: string, given?: Given) => shown(await produce("run", text, given));
const ok = (out: string) => ({ status: "ok", out, err: "", places: [] });
const failed = (out: string, err: string) => ({ status: "error", out, err, places: [] });

/** A module whose `main` does each line in turn. */
const main = (lines: string[], imports: string[] = [], before = "") =>
  `module Main\n${imports.map((name) => `import ${name}\n`).join("")}${before}\nmain : IO ()\nmain = do\n${lines.map((line) => `  ${line}\n`).join("")}`;

/** The range of `found` in `text`. */
function rangeOf(text: string, found: string): Range {
  const at = text.indexOf(found);
  assert.ok(at >= 0, `no ${found}`);
  const place = (offset: number) => {
    const before = text.slice(0, offset).split("\n");
    return { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
  };
  return { start: place(at), end: place(at + found.length) };
}

const ask = async (method: string, text: string, params: object) => {
  const uri = editor.open(text);
  try {
    return await editor.request(method, { textDocument: { uri }, ...params });
  } finally {
    editor.notify("textDocument/didClose", { textDocument: { uri } });
  }
};

const HOLES = `module Main

import Data.Vect

||| Joins 😀 two vectors.
append : Vect n a -> Vect m a -> Vect (n + m) a
append xs ys = ?rhs

flip' : (xs : List a) -> List a
flip' xs = ?flip_rhs
`;

const checks: [name: string, check: () => Promise<void>][] = [
  [
    "input text and arguments reach the program",
    async () => {
      const text = main(
        [
          "args <- getArgs",
          "printLn args",
          "a <- getLine",
          "b <- getLine",
          "c <- getLine",
          "printLn (a, b, c)",
        ],
        ["System"],
      );
      assert.deepEqual(
        await run(text, { stdin: "eins ü\n\nzwei", argv: ["a b", "ç"] }),
        ok('["program", "a b", "\\231"]\n("eins \\252", ("", "zwei"))\n'),
      );
      assert.deepEqual(await run(text), {
        ...ok('["program"]\n("", ("", ""))\n'),
        err: "The program runs without input.\n",
      });
    },
  ],
  [
    "a crash shows Idris's words, with the reader's line numbers",
    async () => {
      const hidden = "module Main\n\npartial\nhidden : Nat -> Nat\nhidden 0 = 1\n\n";
      const own =
        'partial\nf : Nat -> Nat\nf 0 = 1\n\npartial\nmain : IO ()\nmain = do\n  putStrLn "a"\n  printLn (f 1)\n';
      assert.deepEqual(
        await run(hidden + own, { firstLine: 6 }),
        failed("a\n", "ERROR: Unhandled input for Main.f at Main:3:1--3:8\n"),
      );
      assert.deepEqual(
        await run(hidden + own.replace("f 1", "hidden 1"), { firstLine: 6 }),
        failed("a\n", "ERROR: Unhandled input for Main.hidden at the setup, line 5\n"),
      );
    },
  ],
  [
    "an exit status ends the run",
    async () => {
      const exit = (code: string) => main(['putStr "a"', `exitWith (${code})`], ["System"]);
      assert.deepEqual(
        await run(exit("ExitFailure 3")),
        failed("a", "The program ended with exit status 3.\n"),
      );
      // The line of ours is an item apart from what the program wrote.
      const { items } = await produce("run", exit("ExitFailure 3"));
      assert.deepEqual(
        items.map(({ id }) => id),
        [undefined, "end"],
      );
      assert.deepEqual(await run(main(['putStr "a"', "exitSuccess"], ["System"])), ok("a"));
    },
  ],
  [
    "a hole that is reached ends the run, and is named",
    async () => {
      const text = `module Main\nf : Nat -> Nat\nf x = ?f_rhs'\n\nmain : IO ()\nmain = do\n  putStrLn "a"\n  printLn (f 1)\n`;
      assert.deepEqual(
        await run(text),
        failed("a\n", "Encountered unimplemented hole Main.f_rhs'\n"),
      );
    },
  ],
  [
    "a module without main is checked, and one with an error does not run",
    async () => {
      const { status, items } = await produce("run", HOLES);
      assert.equal(status, "ok");
      assert.deepEqual(items, [
        {
          kind: "text/plain",
          data: "Checked Main: 2 holes. It has no main to run.\n?rhs at line 7 : Vect (plus n m) a\n?flip_rhs at line 10 : List a\n",
        },
      ]);
      const wrong = await run(main(['putStrLn "a"', "putStrLn 1"]));
      assert.equal(wrong.status, "error");
      assert.equal(wrong.out, "");
      assert.match(wrong.places[0] ?? "", /^6:12 .*Can't find an implementation for Num String/s);
    },
  ],
  [
    "a warning does not stop the run",
    async () => {
      const text = main(["printLn (f 1)"], [], "f : Nat -> Nat\nf 0 = 1\nf (S k) = 2\nf x = 3\n");
      assert.deepEqual(await run(text), { ...ok("2\n"), places: ["5:1 Unreachable clause: f x"] });
    },
  ],
  [
    "a function without a case is marked, and the outputs go on",
    async () => {
      const f = "f : Nat -> Nat\nf 0 = ?zero\n\ng : Nat -> Nat\ng 0 = 7\n\n";
      const marks = [
        "3:1 f is not covering.\n\nMissing cases:\n    f (S _)",
        "6:1 g is not covering.\n\nMissing cases:\n    g (S _)",
        "9:1 main is not covering.\n\nCalls non covering function Main.g",
      ];
      const text = (n: number) => `module Main\n\n${f}main : IO ()\nmain = printLn (g ${n})\n`;
      assert.deepEqual(await run(text(0)), { ...ok("7\n"), places: marks });
      assert.deepEqual(await run(text(1)), {
        ...failed("", "ERROR: Unhandled input for Main.g at Main:7:1--7:8\n"),
        places: marks,
      });
      const holes = await produce("holes", text(0));
      assert.match(JSON.stringify(holes.items), /\?zero at line 4/);
      const value = await produce("value", text(0), { range: rangeOf(text(0), "g 0") });
      assert.deepEqual(value.items[0]?.data, { language: "idris2", text: "7\n" });
      // Other errors stop it.
      const total = text(0)
        .replace("g 0 = 7", "g n = g (S n)")
        .replace("g : Nat", "total\ng : Nat");
      const { out, places } = await run(total);
      assert.equal(out, "");
      assert.match(places.join("\n"), /g is not total, possibly not terminating/);
    },
  ],
  [
    "what makes no program is said at its place, or at main",
    async () => {
      const int = await run("module Main\n\nx : Int\nx = 1\n\nmain : Int\nmain = x\n", {
        firstLine: 1,
      });
      assert.deepEqual(int, {
        ...failed("", ""),
        places: ["6:1 When unifying:\n    Int\nand:\n    IO ?a\nMismatch between: Int and IO ?a."],
      });
      const beep = await run(
        '%foreign "beep:x"\nprim__beep : PrimIO ()\n\nmain : IO ()\nmain = primIO prim__beep\n',
      );
      assert.equal(beep.places.length, 1);
      assert.match(
        beep.places[0] ?? "",
        /^1:1 The given specifier '\["beep:x"\]' was not accepted by any backend\.[^:]*:[^:]*documentation\.$/,
      );
    },
  ],
  [
    "a main in a namespace runs, if it is exported",
    async () => {
      const text = 'module Main\n\nnamespace A\n  export\n  main : IO ()\n  main = putStrLn "a"\n';
      assert.deepEqual(await run(text), ok("a\n"));
      assert.deepEqual((await run(text.replace("  export\n", ""))).places, [
        "1:1 Name Main.A.main is private.",
      ]);
    },
  ],
  [
    "what a page cannot do is said plainly",
    async () => {
      const process = await run(main(['ignore (System.system "ls")'], ["System"]));
      assert.deepEqual(
        process,
        failed(
          "",
          "ERROR: The program starts another program, which a page in a browser cannot do\n",
        ),
      );
      const thread = await run(main(['ignore (fork (putStrLn "a"))'], ["System.Concurrency"]));
      assert.deepEqual(
        thread,
        failed("", "ERROR: The program starts a thread, which a page in a browser cannot do\n"),
      );
      const foreign = await run(
        main(["primIO prim__beep"], [], '%foreign "C:beep,libncurses"\nprim__beep : PrimIO ()\n'),
      );
      assert.deepEqual(
        foreign,
        failed("", "ERROR: The program calls the C function beep, which is not in this page\n"),
      );
      const other = await run(
        main(
          ['primIO (prim__puts "x")'],
          [],
          '%foreign "C:puts,libc 6"\nprim__puts : String -> PrimIO ()\n',
        ),
      );
      assert.deepEqual(
        other,
        failed(
          "",
          "ERROR: The program calls a C function with other types than the function has\n",
        ),
      );
      const back = await run(
        main(
          ["Just b <- newBuffer 8 | _ => pure ()", "primIO (prim__qsort b 2 4 (\\x, y => 0))"],
          ["Data.Buffer"],
          '%foreign "C:qsort,libc 6"\nprim__qsort : Buffer -> Int -> Int -> (AnyPtr -> AnyPtr -> Int) -> PrimIO ()\n',
        ),
      );
      assert.deepEqual(
        back,
        failed(
          "",
          "ERROR: The program gives a C function one of its own to call, which this page cannot do\n",
        ),
      );
      const signal = (name: string) =>
        run(main([`ignore (raiseSignal ${name})`], ["System.Signal"]));
      assert.deepEqual(
        await signal("(SigPosix SigQUIT)"),
        failed("", "The program was aborted.\n"),
      );
      assert.deepEqual(
        await signal("SigINT"),
        failed("", "The program ended with exit status 255.\n"),
      );
    },
  ],
  [
    "a call a million deep returns",
    async () => {
      const text = main(
        ["printLn (count 1000000)"],
        [],
        "count : Nat -> Integer\ncount 0 = 0\ncount (S n) = 2 + count n\n",
      );
      assert.deepEqual(await run(text), ok("2000000\n"));
    },
  ],
  [
    "a full memory ends the run, and the next one starts afresh",
    async () => {
      const text = main(
        ['putStrLn "a"', "printLn (count 0)"],
        [],
        "count : Integer -> Integer\ncount n = 2 + count (n + 1)\n",
      );
      const { status, out, err } = await run(text);
      assert.deepEqual([status, out], ["error", "a\n"]);
      assert.match(err, /The program's memory is full: a page gives it 1 GB\.\n$/);
      assert.deepEqual(await run(main(['putStrLn "a"'])), ok("a\n"));
    },
  ],
  [
    "a loop of a million steps",
    async () => {
      const text = main(
        ["r <- newIORef (the Integer 0)", "count r 1000000", "readIORef r >>= printLn"],
        ["Data.IORef"],
        "count : IORef Integer -> Nat -> IO ()\ncount r 0 = pure ()\ncount r (S n) = do\n  modifyIORef r (+ 1)\n  count r n\n",
      );
      assert.deepEqual(await run(text), ok("1000000\n"));
    },
  ],
  [
    "files are the run's own",
    async () => {
      const text = main(
        [
          'Left e <- readFile "a.txt"',
          "  | Right s => putStrLn s",
          "printLn e",
          'Right () <- writeFile "a.txt" "häl\\nlo" | Left e => printLn e',
          'Right s <- readFile "a.txt" | Left e => printLn e',
          "printLn s",
        ],
        ["System.File"],
      );
      for (let i = 0; i < 2; i++)
        assert.deepEqual(await run(text), ok('File Not Found\n"h\\228l\\nlo"\n'));
    },
  ],
  [
    "the streams have their names in /dev",
    async () => {
      const text = main(
        [
          'Right s <- readFile "/dev/stdin" | Left e => printLn e',
          "putStr s",
          'printLn !(writeFile "/dev/stdout" "out\\n")',
          'printLn !(writeFile "/dev/stderr" "err\\n")',
          'printLn !(writeFile "/dev/tty" "tty\\n")',
        ],
        ["System.File"],
      );
      assert.deepEqual(await run(text, { stdin: "a\nb\n" }), {
        ...ok("a\nb\nout\nRight ()\nRight ()\ntty\nRight ()\n"),
        err: "err\n",
      });
    },
  ],
  [
    "each hole shows what it needs and can use, with the setup's lines left out",
    async () => {
      const { items } = await produce("holes", HOLES, {
        firstLine: 2,
        range: rangeOf(HOLES, "?rhs"),
      });
      const { goals } = (items[0] as Item).data as {
        goals: {
          name: string;
          hypotheses: { names: string[]; type: { text: string } }[];
          conclusion: { text: string; tags: { id: string }[] };
        }[];
      };
      assert.equal(goals.length, 1);
      assert.equal(goals[0]?.name, "?rhs at line 5");
      assert.equal(goals[0]?.conclusion.text, "Vect (plus n m) a");
      assert.deepEqual(goals[0]?.hypotheses.map((h) => `${h.names} : ${h.type.text}`).sort(), [
        "0 a : Type",
        "0 m : Nat",
        "0 n : Nat",
        "xs : Vect n a",
        "ys : Vect m a",
      ]);
      const all = await produce("holes", HOLES);
      assert.equal(((all.items[0] as Item).data as { goals: unknown[] }).goals.length, 2);
      const uri = outputs.open(HOLES);
      const inspect = (tag: string | undefined) =>
        outputs.request("playground/inspect", {
          textDocument: { uri },
          output: "holes",
          item: "holes",
          tag,
        }) as Promise<{ contents: string }>;
      const [vect, plus, n] = goals[0]?.conclusion.tags.map(({ id }) => id) ?? [];
      assert.match((await inspect(vect)).contents, /data Data\.Vect\.Vect : Nat -> Type -> Type/);
      assert.match((await inspect(plus)).contents, /plus : Nat -> Nat -> Nat/);
      assert.match((await inspect(n)).contents, /n : Nat/);
      outputs.notify("textDocument/didClose", { textDocument: { uri } });
    },
  ],
  [
    "a selection has a type and a value",
    async () => {
      const text =
        'module Main\n\ns : String\ns = "é😀"; x : Integer\nx = 2 * 3\n\ny : Integer\ny = let a = 1\n        b = 2\n    in a + b\n-- {- a -} :set showtypes\n';
      const of = async (output: string, found: string) => {
        const { status, items } = await produce(output, text, { range: rangeOf(text, found) });
        const { kind, data } = items[0] ?? {};
        if (kind === "application/vnd.playground.code+json") return (data as { text: string }).text;
        return shown({ status, items }).places.join("\n");
      };
      assert.equal(await of("value", "2 * 3"), "6\n");
      assert.equal(await of("value", "let a = 1\n        b = 2\n    in a + b"), "3\n");
      assert.equal(await of("type", "x"), "Main.x : Integer\n");
      assert.match(await of("value", "module Main"), /^1:\d+ /);
      assert.match(await of("type", '"é😀"; x'), /^4:10 /);
      // A command of the REPL is not carried out, also behind a comment.
      assert.match(await of("value", "{- a -} :set showtypes"), /^11:4 This is no expression/);
      assert.equal(await of("value", "2 * 3"), "6\n");
    },
  ],
  [
    "the JavaScript of main",
    async () => {
      const { items } = await produce("javascript", main(['putStrLn "hello"']));
      assert.match(String(items[0]?.data), /A run uses its default backend, Chez Scheme/);
      const { language, text } = (items[1] as Item).data as { language: string; text: string };
      assert.equal(language, "javascript");
      assert.match(
        text,
        /^\/\/ The first \d+ lines, the backend's own functions, are left out\.\n/,
      );
      assert.match(text, /hello/);
    },
  ],
  [
    "two documents run at once, each with its own text",
    async () => {
      const text = (name: string) =>
        main(
          [
            `traverse_ printLn (replicate 200 "${name}")`,
            `ignore (writeFile "x" "${name}")`,
            'Right s <- readFile "x" | _ => pure ()',
            "putStrLn s",
          ],
          ["Data.List", "System.File"],
        );
      const wanted = (name: string) => ok(`${`"${name}"\n`.repeat(200)}${name}\n`);
      const [a, b, c] = await Promise.all([run(text("a")), run(text("b")), run(text("a"))]);
      assert.deepEqual([a, b, c], [wanted("a"), wanted("b"), wanted("a")]);
    },
  ],
  [
    "the editor hovers, completes, defines and splits",
    async () => {
      const hover = async (found: string, text = HOLES) =>
        (
          (await ask("textDocument/hover", text, { position: rangeOf(text, found).start })) as {
            contents: { value: string };
          } | null
        )?.contents.value ?? "";
      assert.match(
        await hover("append xs"),
        /append : Vect n a -> Vect m a -> Vect \(n \+ m\) a\n {2}Joins 😀 two/,
      );
      assert.match(await hover("?rhs"), /xs : Vect n a[\s\S]*rhs : Vect \(plus n m\) a/);
      assert.match(await hover("import"), /Import/i);

      const complete = async (text: string, after: string) => {
        const { end } = rangeOf(text, after);
        const found = (await ask("textDocument/completion", text, { position: end })) as
          | { items: { label: string }[] }
          | { label: string }[];
        return (Array.isArray(found) ? found : found.items).map(({ label }) => label);
      };
      const broken = `${HOLES}\ng : Nat\ng = repl`;
      const labels = await complete(broken, "g = repl");
      for (const label of ["replicate", "putStrLn", "append", "Vect", "where"])
        assert.ok(labels.includes(label), `no ${label}`);
      assert.ok((await complete("module Main\nimport Data.S", "Data.S")).includes("Data.String"));

      // While an import is wrong: the names of before, or of every module.
      const uri = editor.open(HOLES);
      const position = rangeOf(HOLES, "import").start;
      await editor.request("textDocument/completion", { textDocument: { uri }, position });
      const wrong = HOLES.replace("import Data.Vect", "import Data.Vect\nimport Data.Vec");
      editor.notify("textDocument/didChange", {
        textDocument: { uri, version: 2 },
        contentChanges: [{ text: wrong }],
      });
      const offered = JSON.stringify(
        await editor.request("textDocument/completion", { textDocument: { uri }, position }),
      );
      for (const label of ["replicate", "putStrLn"])
        assert.ok(offered.includes(`"${label}"`), `no ${label}`);
      editor.notify("textDocument/didClose", { textDocument: { uri } });
      const fresh = "module Main\nimport Data.Vec\n\nmain : IO ()\nmain = putStrLn 1\n";
      assert.ok((await complete(fresh, "main = ")).includes("putStrLn"));
      assert.match(await hover("putStrLn", fresh), /Prelude\.IO\.putStrLn : /);

      const definition = (await ask(
        "textDocument/definition",
        `${HOLES}\nz : Nat\nz = length (flip' [1])\n`,
        {
          position: { line: 12, character: 13 },
        },
      )) as { range: Range };
      assert.equal(definition.range.start.line, 8);

      const range = rangeOf(HOLES, "xs = ?flip");
      const actions = (await ask("textDocument/codeAction", HOLES, {
        range: { start: range.start, end: range.start },
        context: { diagnostics: [] },
      })) as { title: string; edit: { changes: Record<string, { newText: string }[]> } }[];
      const split = actions.find(({ title }) => title.startsWith("Case split"));
      assert.equal(
        Object.values(split?.edit.changes ?? {})[0]?.[0]?.newText,
        "flip' [] = ?flip_rhs_0\nflip' (x :: xs) = ?flip_rhs_1",
      );
    },
  ],
];

let wrong = 0;
for (const [name, check] of checks) {
  const start = performance.now();
  try {
    await check();
    console.log(`ok   ${name} (${Math.round(performance.now() - start)} ms)`);
  } catch (error) {
    wrong++;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.slice(0, 2000) : error}`);
  }
}
await Promise.all([outputs.close(), editor.close()]);
if (wrong > 0) process.exit(1);
