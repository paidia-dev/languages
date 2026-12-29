/**
 * Runs programs that import Hackage packages through a Haskell package built
 * with `lens` and `optics` (`packages.haskell-lens-optics`), under Node.js in
 * the world the sandbox frame gives its worker. Run by the `haskell-packages`
 * check:
 *
 *   node languages/haskell/packages.check.ts <package-dir>
 *
 * It covers Template Haskell (`makeLenses`, `makeFieldLabelsNoPrefix`:
 * splices run in GHC's interpreter and load the packages' shared libraries),
 * a program using only the libraries' functions, a type error and a module that
 * is not there, both found while typing, and hover and completion on names the
 * packages export.
 */
import { openPackage } from "./harness.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: packages.check.ts <package-dir>");

const harness = await openPackage(dir);

let failed = 0;
function expect(name: string, condition: boolean, detail: () => string) {
  if (condition) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}\n${detail()}`);
  }
}

// The package's default language is GHC2024 (the engine's `language`):
// LambdaCase and DerivingStrategies need no pragma, in Run and in the editor.
const ghc2024 = `data Shape = Circle Double | Square Double deriving stock (Show)

area :: Shape -> Double
area = \\case
  Circle r -> 3 * r * r
  Square s -> s * s

main :: IO ()
main = mapM_ (print . area) [Circle 1, Square 2]
`;
{
  const got = await harness.run(ghc2024);
  expect(
    "GHC2024 as the default language: \\case and deriving stock, no pragma",
    got.status === "ok" && got.text === "3.0\n4.0\n",
    () => JSON.stringify(got),
  );
  const seen = (await harness.typecheck(ghc2024)).filter((d) => d.includes(" error:"));
  expect("GHC2024 in the editor too", seen.length === 0, () => seen.join("\n"));
}

const lens = `{-# LANGUAGE TemplateHaskell #-}
import Control.Lens

data Person = Person { _name :: String, _age :: Int } deriving (Show)
makeLenses ''Person

main :: IO ()
main = do
  let p = Person "Ada" 36
  putStrLn (p ^. name)
  print (p & age +~ 1)
  print (over (traverse . _1) (+ 1) [(1 :: Int, 'a'), (2, 'b')])
`;
{
  const got = await harness.run(lens);
  expect(
    "Control.Lens with a makeLenses splice",
    got.status === "ok" &&
      got.text === "Ada\nPerson {_name = \"Ada\", _age = 37}\n[(2,'a'),(3,'b')]\n",
    () => JSON.stringify(got),
  );
}

const optics = `{-# LANGUAGE DataKinds, FlexibleInstances, MultiParamTypeClasses #-}
{-# LANGUAGE OverloadedLabels, TemplateHaskell, TypeFamilies, UndecidableInstances #-}
import Optics

data Pet = Pet { name :: String, age :: Int } deriving (Show)
makeFieldLabelsNoPrefix ''Pet

data Owner = Owner { _pet :: Pet, _title :: String } deriving (Show)
makeLenses ''Owner

main :: IO ()
main = do
  let o = Owner (Pet "Rex" 3) "Dr"
  putStrLn (view (pet % #name) o)
  print (over (pet % #age) (+ 1) o)
  print (toListOf (traversed % _2) [(1 :: Int, "a"), (2, "b")])
`;
{
  const got = await harness.run(optics);
  expect(
    "Optics with generated labels and lenses",
    got.status === "ok" &&
      got.text === 'Rex\nOwner {_pet = Pet {name = "Rex", age = 4}, _title = "Dr"}\n["a","b"]\n',
    () => JSON.stringify(got),
  );
}

const generic = `{-# LANGUAGE DataKinds, DeriveGeneric, OverloadedLabels, OverloadedRecordDot #-}
import GHC.Generics (Generic)
import Optics

data Pet = Pet { name :: String, age :: Int } deriving (Show, Generic)

main :: IO ()
main = do
  let p = Pet "Rex" 3
  putStrLn (view #name p)
  print (set #age 4 p)
  putStrLn p.name
`;
{
  const got = await harness.run(generic);
  expect(
    "Optics with generic labels, and a boot library beside them",
    got.status === "ok" && got.text === 'Rex\nPet {name = "Rex", age = 4}\nRex\n',
    () => JSON.stringify(got),
  );
}

const wrong = `import Control.Lens

main :: IO ()
main = putStrLn (view _1 (1 :: Int, 'x'))
`;
{
  const got = await harness.typecheck(wrong);
  expect(
    "a type error with lens, while typing",
    got.some((d) => d.startsWith("4:") && d.includes("error")),
    () => JSON.stringify(got),
  );
}

{
  const got = await harness.messages("import Data.Aeson\n\nmain = print 1\n");
  const lines = got[0]?.split("\n") ?? [];
  expect(
    "a module that is not there: what is",
    lines[0] === "Could not find module ‘Data.Aeson’." &&
      lines.includes("This playground has lens, optics, besides the packages that come with GHC."),
    () => JSON.stringify(got),
  );
}

{
  const hover = await harness.hover(wrong, 3, 20);
  expect("hover on a lens combinator", hover.includes("view") && hover.includes("::"), () =>
    JSON.stringify(hover),
  );
}
{
  const items = await harness.complete("import Control.Lens\n\nmain = ma\n", 2, 9);
  const found = items.find((i) => i.label === "makeLenses");
  expect(
    "completion offers names the packages export, with their types",
    found?.detail?.includes("Name") === true,
    () => `${items.length} items, makeLenses: ${JSON.stringify(found)}`,
  );
}

await harness.terminate();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
