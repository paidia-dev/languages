/**
 * Runs the Haskell package's examples through its compiler worker, under Node.js
 * in the world the sandbox frame gives it (the conformance kit's host), and
 * compares each with its `.expected` file. Run by the `haskell-examples` check:
 *
 *   node languages/haskell/check.ts <package-dir> <examples-dir>
 *
 * Every `<name>.hs` of the examples directory runs twice (a second run shows
 * that runs do not affect each other). A program that compiles prints its
 * text, which must equal `<name>.expected`. A name ending in `error` must
 * fail to compile instead: its `.expected` lists the diagnostics, one per
 * line, as `line:column severity: first line of the message`. (The
 * conformance kit takes only examples that run, so these are checked here.)
 * The fixed programs after that cover warnings, an exception the program does
 * not handle, threads that wait for ever, a program without `main` and one
 * whose module has another name, one importing `text`, and hover and
 * completion, also while a line is being written.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { openPackage } from "./harness.ts";

const [dir, examples] = process.argv.slice(2);
if (!dir || !examples) throw new Error("usage: check.ts <package-dir> <examples-dir>");

const { run, terminate, hover: hoverOf, complete } = await openPackage(dir);

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

// First, as a library is loaded once: a program shows nothing of that.
{
  const got = await run(
    "import System.Directory\nmain :: IO ()\nmain = getCurrentDirectory >>= putStrLn\n",
  );
  expect("the first import of a library that uses C's", got.text === "/tmp/code\n", () =>
    JSON.stringify(got),
  );
}

{
  const got = await run(
    "import System.Environment\nmain :: IO ()\nmain = do\n  line <- getLine\n  name <- getProgName\n  args <- getArgs\n  print (line, name, args)\n",
    {},
    { stdin: "Zoë\nleft\n", argv: ["two words", "é", ""] },
  );
  expect(
    "a line of the input and the arguments",
    got.text === '("Zo\\235","Main.hs",["two words","\\233",""])\n',
    () => JSON.stringify(got),
  );
  const next = await run(
    "import System.Environment\nmain :: IO ()\nmain = do\n  rest <- getContents\n  args <- getArgs\n  print (rest, args)\n",
  );
  expect(
    "the next run sees neither, and says that it has no input",
    next.text === 'The program runs without input.\n("",[])\n',
    () => JSON.stringify(next),
  );
}

// Not a page's tests, beside the code they are for; nor the examples with an input or files, which the kit runs.
const names = (await readdir(examples))
  .filter((f) => /^(?!files\.)[a-z].*\.hs$/.test(f) && !f.endsWith(".tests.hs") && f !== "input.hs")
  .map((f) => f.slice(0, -3));
for (const name of names.sort()) {
  const code = await readFile(join(examples, `${name}.hs`), "utf8");
  const expected = await readFile(join(examples, `${name}.expected`), "utf8");
  const fails = name.endsWith("error");
  for (const round of [1, 2]) {
    const got = await run(code);
    const shown = fails ? `${got.diagnostics.join("\n")}\n` : got.text;
    expect(
      `examples/${name} (run ${round})`,
      shown === expected && got.status === (fails ? "error" : "ok"),
      () =>
        `status ${got.status}, got ${JSON.stringify(shown)}, expected ${JSON.stringify(expected)}`,
    );
  }
}

{
  const got = await run(
    'main :: IO ()\nmain = do\n  let unused = 1 :: Int\n  putStr "no newline"\n',
  );
  expect(
    "output without a final newline, and an unused binding",
    got.status === "ok" && got.text === "no newline",
    () => JSON.stringify(got),
  );
}
{
  const got = await run(
    'main :: IO ()\nmain = do\n  putStrLn "before"\n  _ <- error "boom"\n  putStrLn "after"\n',
  );
  expect(
    "an exception the program does not handle",
    got.status === "error" &&
      got.text.startsWith("before\n") &&
      got.text.includes("boom") &&
      !got.text.includes("after") &&
      !got.text.includes("panic"),
    () => JSON.stringify(got),
  );
}
{
  const got = await run('hello :: IO ()\nhello = putStrLn "hi"\n');
  expect("a program without main", got.status === "error" && got.diagnostics.length > 0, () =>
    JSON.stringify(got),
  );
}
{
  const got = await run('main :: IO ()\nmain = putStrLn "unterminated\n');
  expect("a syntax error", got.status === "error" && got.diagnostics.length > 0, () =>
    JSON.stringify(got),
  );
}
{
  const waits = (action: string) =>
    `import Control.Concurrent\nimport GHC.Conc\nmain :: IO ()\nmain = putStrLn "waits" >> ${action}\n`;
  for (const [action, operation] of [
    ["newEmptyMVar >>= takeMVar", "an MVar operation"],
    ["atomically retry", "an STM transaction"],
  ] as const) {
    const started = performance.now();
    const got = await run(waits(action));
    const took = performance.now() - started;
    expect(
      `a wait that nothing ends: ${action}`,
      got.status === "error" &&
        got.text.startsWith(`waits\nthread blocked indefinitely in ${operation}`) &&
        // Long before the limit of 120 s, on a busy machine too.
        took < 10_000,
      () => JSON.stringify({ ...got, took }),
    );
  }
}
{
  const got = await run(
    'module Foo (f) where\nf, main :: IO ()\nf = main\nmain = putStrLn "foo"\n',
  );
  expect("a module that is not Main", got.status === "ok" && got.text === "foo\n", () =>
    JSON.stringify(got),
  );
}
{
  const got = await run(
    "import GHC.Stack\nf :: HasCallStack => String\nf = prettyCallStack callStack\nmain :: IO ()\nmain = putStrLn f\n",
  );
  expect(
    "the reader's file by its name alone",
    got.text === "CallStack (from HasCallStack):\n  f, called at Main.hs:5:17 in main:Main\n",
    () => JSON.stringify(got),
  );
}
{
  // `text` links the C++ library (system-cxx-std-lib).
  const got = await run(
    'import qualified Data.Text as T\nmain :: IO ()\nmain = putStrLn (T.unpack (T.toUpper (T.pack "hello")))\n',
  );
  expect("a program using text", got.status === "ok" && got.text === "HELLO\n", () =>
    JSON.stringify(got),
  );
}
{
  const hover = await hoverOf('main :: IO ()\nmain = putStrLn (show (length "abc"))\n', 1, 8);
  expect("hover: the type of a name", hover.includes("putStrLn :: String -> IO ()"), () =>
    JSON.stringify(hover),
  );
}
{
  const items = await complete("f :: Int -> Int\nf xyz = xyz + 1\n", 1, 14);
  const local = items.find((i) => i.label === "xyz");
  const global = items.find((i) => i.label === "putStrLn");
  expect(
    "completion: a local binder and a name of the Prelude, with types",
    local?.detail === "Int" && global?.detail === "String -> IO ()",
    () => JSON.stringify({ local, global }),
  );
}

{
  // Programs that GHC does not take: a name to come after `M.`, and a `do` with no end.
  const imports = "import qualified Data.Map as M\nimport Data.List\n";
  const module = `${imports}f :: Int\nf = M.\nmain :: IO ()\nmain = pure ()\n`;
  const qualified = (await complete(module, 3, 6)).map(({ label }) => label);
  expect(
    "completion after `M.`: that module's names alone",
    qualified.includes("empty") && !qualified.includes("putStrLn"),
    () => JSON.stringify(qualified),
  );
  const unfinished = `${imports}g :: Int -> Int\ng n = n\nmain :: IO ()\nmain = do\n  let x = case g 1 of\n  so\n`;
  const names = (await complete(unfinished, 7, 4)).map(({ label }) => label);
  expect(
    "completion in a program that does not parse",
    ["sortOn", "g", "M"].every((name) => names.includes(name)) && !names.includes("insertWith"),
    () => JSON.stringify(names),
  );
}

await terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
