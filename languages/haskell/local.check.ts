/**
 * Runs a program that imports `linear-base` (a Hackage package from nixpkgs,
 * built with the wasm32-wasi GHC) and a local cabal package
 * (`languages/haskell/linear-demo`, given to `mkHaskellEngine` as
 * `{ name, src }`), through a package built with both
 * (`packages.haskell-linear`). Run by the `haskell-local` check:
 *
 *   node languages/haskell/local.check.ts <package-dir>
 *
 * It covers a run in the bytecode interpreter, the editor's diagnostics, and
 * hover and completion on names of the local package.
 */
import { openPackage } from "./harness.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: local.check.ts <package-dir>");

const harness = await openPackage(dir);

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

const program = `import Linear.Demo
import System.IO.Linear (fromSystemIOU, withLinearIO)

main :: IO ()
main = do
  print (case swapL (Pair (1 :: Int) 'x') of Pair c n -> (c, n))
  print (twice (+ 1) (1 :: Int))
  withLinearIO (fromSystemIOU (putStrLn "from linear IO"))
`;
{
  const got = await harness.run(program);
  expect(
    "linear-base and a local package, in a run",
    got.status === "ok" && got.text === "('x',1)\n3\nfrom linear IO\n",
    () => JSON.stringify(got),
  );
}
{
  const seen = (await harness.typecheck(program)).filter((d) => d.includes(" error:"));
  expect("no error while typing", seen.length === 0, () => seen.join("\n"));
}
{
  const hover = await harness.hover(program, 5, 16);
  expect(
    "hover on a name of the local package gives its type",
    hover.includes("swapL ::") && hover.includes("Pair b a"),
    () => JSON.stringify(hover),
  );
}
{
  const items = await harness.complete("import Linear.Demo\n\nmain = sw\n", 2, 9);
  const found = items.find((i) => i.label === "swapL");
  expect(
    "completion offers the local package's names",
    found?.detail?.includes("Pair") === true,
    () => JSON.stringify(found),
  );
}
{
  const wrong = `{-# LANGUAGE LinearTypes #-}
import Linear.Demo

f :: Pair a b %1 -> (a, a)
f (Pair x _) = (x, x)
`;
  const got = await harness.compile(wrong);
  expect(
    "a linearity error, from the Compile output",
    got.status === "error" && got.text.includes("linear"),
    () => JSON.stringify(got),
  );
}

await harness.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
