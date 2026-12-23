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
 * not handle, a program without `main`, one importing `text`, and hover and
 * completion.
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

// Not a page's tests, beside the code they are for.
const names = (await readdir(examples))
  .filter((f) => f.endsWith(".hs") && !f.endsWith(".tests.hs"))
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

await terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
