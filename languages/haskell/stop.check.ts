/**
 * What a program leaves behind in the one GHC that runs them all (docs/plan.md L63), under Node.js
 * as `check.ts`. Run by the `haskell-stop` check:
 *
 *   node languages/haskell/stop.check.ts <package-dir>
 *
 * First, programs are stopped while the libraries they import are loaded. Then each program is
 * stopped at the moment its name says, alone and with a second run waiting behind it. Nothing but
 * its own text may come from the second run and from the next, and the host must not have to
 * restart the worker. Then a program that ends by itself and leaves something behind, and 200 runs
 * in a row, a third of them stopped.
 */
import { openPackage } from "./harness.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: stop.check.ts <package-dir>");

const { run, typecheck, restarts, terminate } = await openPackage(dir);

let failed = 0;
function expect(name: string, condition: boolean, found: unknown) {
  if (!condition) failed++;
  console.log(condition ? `ok   ${name}` : `FAIL ${name}\n${JSON.stringify(found)}`);
}

const IMPORTS = [
  "import Control.Concurrent",
  "import Control.Exception",
  "import Control.Monad",
  "import Data.IORef",
  "import System.IO",
];
/** A program that runs `lines` as its `main`. */
const program = (...lines: string[]) =>
  `${IMPORTS.join("\n")}\nmain :: IO ()\nmain = do\n${lines.map((l) => `  ${l}\n`).join("")}`;
/** What a program that reads is told first (../ended.ts). */
const NO_INPUT = "The program runs without input.\n";
const prints = (text: string) => program(`putStrLn "${text}"`);

/**
 * Runs `code` and stops it `after` ms from its first text, or from its start if `early`; calls
 * `beside` once it is under way.
 */
async function stopped(code: string, after: number, early = false, beside = () => {}) {
  const stop = new AbortController();
  const begin = () => {
    setTimeout(() => stop.abort(), after);
  };
  try {
    const { status, text } = await run(code, () => {
      if (early) begin();
      setTimeout(beside, 1);
      return { signal: stop.signal, onItems: begin };
    });
    return `not stopped: ${status} ${text}`;
  } catch (error) {
    return (error as Error).name;
  }
}

/** What a run says, or how it failed. */
const said = (code: string): Promise<string> =>
  run(code, { timeoutMs: 20_000 }).then(
    ({ status, text }) => `${status}: ${text}`,
    (error: Error) => `${error.name}: ${error.message}`,
  );

await run(prints("first"));

// Each of these loads libraries that none before it has loaded.
const loads: [after: number, imports: string, text: string][] = [
  [30, "import qualified Data.Text as T", 'T.unpack (T.toUpper (T.pack "x"))'],
  [60, "import Text.Parsec", 'either show id (parse (many1 letter) "" "X1")'],
  [90, "import Data.Time", "map (const 'X') (take 1 (show (fromGregorian 2026 12 22)))"],
  [120, "import Language.Haskell.TH", '$(litE (stringL "X"))'],
];
for (const [after, imports, text] of loads) {
  const code = `{-# LANGUAGE TemplateHaskell #-}\n${imports}\nmain :: IO ()\nmain = putStrLn (${text})\n`;
  const first = await stopped(code, after, true);
  const again = await said(code);
  expect(
    `stopped ${after} ms into a run that loads libraries (${imports}); the same run`,
    (first === "AbortError" || first === "not stopped: ok X\n") &&
      again === "ok: X\n" &&
      restarts() === 0,
    { first, again, restarts: restarts() },
  );
}

const SILENT = "while GHC compiles";
const LATE = 'putStrLn "late"';
const cases: Record<string, string> = {
  [SILENT]: program(
    ...Array.from({ length: 60 }, (_, i) => `print (show [${i} :: Int], ${i} :: Double)`),
  ),
  "in threadDelay": program('putStrLn "waits"', "threadDelay 1000000000", LATE),
  "on an MVar": program('putStrLn "waits"', "v <- newEmptyMVar", "takeMVar v", LATE),
  "while it computes": program('putStrLn "computes"', "print (length [1 :: Integer ..])"),
  "while it prints": program("forM_ [1 :: Int ..] print"),
  "in a bracket whose end waits and prints": program(
    'let end = putStrLn "closing" >> threadDelay 1000000000 >> putStrLn "closed"',
    'bracket_ (putStrLn "opened") end (threadDelay 1000000000)',
  ),
  "with a handler for every exception": program(
    'putStrLn "goes on"',
    'forever (threadDelay 1000 `catch` \\e -> putStrLn ("caught " ++ show (e :: SomeException)))',
  ),
  "with text it has not written, and threads of its own": program(
    'putStrLn "forks"',
    '_ <- forkIO (forever (putStrLn "tick" >> threadDelay 100))',
    "hSetBuffering stdout (BlockBuffering Nothing)",
    'putStr "left over"',
    "threadDelay 1000000000",
  ),
};
for (const [name, code] of Object.entries(cases)) {
  for (const after of [0, 30]) {
    const first = await stopped(code, after, name === SILENT);
    const next = await said(prints("next"));
    expect(
      `stopped ${name}, ${after} ms on; the next run`,
      first === "AbortError" && next === "ok: next\n" && restarts() === 0,
      { first, next, restarts: restarts() },
    );
  }
  let second: Promise<string> | undefined;
  const first = await stopped(code, 30, name === SILENT, () => {
    second = said(prints("beside"));
  });
  const beside = await second;
  const next = await said(prints("next"));
  expect(
    `stopped ${name}, another run beside it`,
    first === "AbortError" &&
      beside === "ok: beside\n" &&
      next === "ok: next\n" &&
      restarts() === 0,
    { first, beside, next, restarts: restarts() },
  );
}
{
  let others: Promise<string[]> | undefined;
  const first = await stopped(cases["in threadDelay"] as string, 60, false, () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    const never = run(prints("never"), { signal: stop.signal });
    others = Promise.all([
      never.then(
        ({ text }) => text,
        (error: Error) => error.name,
      ),
      said(prints("last")),
    ]);
  });
  const [waiting, last] = (await others) ?? [];
  expect(
    "a run stopped while it waits for its turn does not begin",
    first === "AbortError" && waiting === "AbortError" && last === "ok: last\n",
    { first, waiting, last },
  );
}
{
  // What is typed is checked. With the program that ran last still loaded, a check once ran it again.
  await stopped(cases["while it computes"] as string, 0);
  const found = await typecheck("main :: IO ()\nmain = putStrLn (1 :: Int)\n").catch(String);
  expect("a check after a stopped program", Array.isArray(found) && found.length === 1, found);
}
{
  const first = await said(
    program(
      'forM_ [1 .. 3 :: Int] $ \\i -> newIORef i >>= \\r -> mkWeakIORef r (putStrLn "finalizer")',
      "_ <- forkIO (forever (threadDelay 1000 `catch` \\e -> print (e :: SomeException)))",
      '_ <- forkIO (threadDelay 1000000000 `finally` putStrLn "cleanup")',
      "threadDelay 10000",
      "hSetEncoding stdout latin1",
      "hSetBuffering stdout (BlockBuffering Nothing)",
      'interact id >> putStr "over"',
      "hClose stdout",
    ),
  );
  const second = await said(
    `import System.Mem\n${program("performMajorGC", 'interact id >> putStrLn "λ"')}`,
  );
  expect(
    "what a program leaves ends with it: threads, finalizers, what it did to stdin and stdout",
    first === `ok: ${NO_INPUT}over` && second === `ok: ${NO_INPUT}λ\n` && restarts() === 0,
    { first, second },
  );
}
{
  const RUNS = 200;
  const wrong: string[] = [];
  let ended = 0;
  const memory: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const text = `run ${i}`;
    const code = program(`putStrLn "${text}"`, "threadDelay 20000");
    if (i % 3 === 0) {
      // From the start of the compile to after the end.
      const how = await stopped(code, (i * 37) % 80, true);
      if (how === "AbortError") ended++;
      else if (how !== `not stopped: ok ${text}\n`) wrong.push(how);
    } else {
      const got = await said(code);
      if (got !== `ok: ${text}\n`) wrong.push(got);
    }
    if (i === RUNS / 4 || i === RUNS - 1) memory.push(process.memoryUsage().rss);
  }
  // A run whose threads are kept costs a quarter of a megabyte.
  const grown = ((memory[1] as number) - (memory[0] as number)) / 2 ** 20;
  expect(
    `${RUNS} runs, ${ended} of them stopped, with level memory`,
    wrong.length === 0 && ended > 0 && restarts() === 0 && grown < 25,
    { wrong, ended, restarts: restarts(), grown },
  );
}

await terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
