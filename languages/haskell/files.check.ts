/**
 * Checks what a Haskell program makes of the files beside it (docs/plan.md L91), at a run, in a page's
 * tests and in the editor. Run by the `haskell-files` check:
 *
 *   node languages/haskell/files.check.ts <package-dir>
 */
import { checkFiles } from "../files.check.ts";

const answer = {
  name: "Answer.hs",
  text: "module Answer where\n\nanswer :: Int -> Int\nanswer n = n * 2\n",
};
const asks = "import Answer (answer)\n\nmain :: IO ()\nmain = print (answer 21)\n";
const reads = 'main :: IO ()\nmain = readFile "data/a.txt" >>= putStrLn\n';
const splices = {
  name: "Splices.hs",
  text: `{-# LANGUAGE TemplateHaskell #-}
module Splices where
import Language.Haskell.TH
import Answer
number :: Q Exp
number = litE (integerL (toInteger (answer 21)))
`,
};

await checkFiles(process.argv[2], ".hs", [
  {
    name: "a function of a module",
    code: asks,
    files: [answer],
    runs: "ok\n42",
    marks: "",
    leads: { line: 4, character: 15, to: "Answer.hs 4:1" },
  },
  {
    name: "a module with another text",
    code: asks,
    files: [{ ...answer, text: answer.text.replace("* 2", "* 3") }],
    runs: "ok\n63",
    marks: "",
  },
  {
    name: "without the file",
    code: asks,
    files: [],
    runs: /^error\nat 1:1 Could not find module ‘Answer’/,
    marks: /^at 1:1 Could not find module ‘Answer’/,
  },
  {
    name: "a module in a directory that imports another, one of them named like the document",
    code: "import qualified Shapes.Square as S\nimport Data.List (sort)\n\nmain :: IO ()\nmain = print (sort [S.area 3, 1])\n",
    files: [
      answer,
      {
        name: "Shapes/Square.hs",
        text: "module Shapes.Square where\nimport Answer\narea :: Int -> Int\narea n = n * n * answer 1\n",
      },
      { name: "Main.hs", text: "nothing" },
    ],
    runs: "ok\n[1,18]",
    marks: "",
  },
  {
    name: "a splice of a module",
    code: "{-# LANGUAGE TemplateHaskell #-}\nimport Splices\n\nmain :: IO ()\nmain = print ($(number) :: Int)\n",
    files: [answer, splices],
    runs: "ok\n42",
    marks: "",
  },
  {
    name: "a text that the program opens",
    code: reads,
    files: [{ name: "data/a.txt", text: "é😀" }],
    runs: "ok\né😀",
    marks: "",
  },
  {
    name: "the next program has no text of the last",
    code: reads,
    files: [],
    runs: /^error\ndata\/a\.txt: openFile: does not exist/,
  },
  {
    name: "an error in a module, and not its warnings",
    code: `-- Answer\n${asks}`,
    files: [{ ...answer, text: 'module Answer where\nanswer n = n\nother :: Int\nother = "a"\n' }],
    runs: /^error\nat 2:8 Answer\.hs:4: Couldn't match type[\s\S]*\[?Char\]?/,
    marks: /^at 2:8 Answer\.hs:4: Couldn't match type[\s\S]*\[?Char\]?/,
  },
  {
    name: "a file that is no Haskell, which GHC says as text",
    code: asks,
    files: [{ name: "Answer.hs", text: "?! (\n" }],
    runs: /^error\nat 1:8 Answer\.hs:1: File name does not match module name/,
    marks: /^at 1:8 Answer\.hs:1: File name does not match module name/,
  },
  {
    name: "a mistake before the program's own code, which GHC says as text",
    code: "import 3\nmain = print 1\n",
    files: [],
    runs: "error\nat 1:8 parse error on input `3'",
    marks: "at 1:8 parse error on input `3'",
  },
  {
    name: "modules that import each other",
    code: asks,
    files: [
      { name: "Answer.hs", text: "module Answer where\nimport Other\n" },
      { name: "Other.hs", text: "module Other where\nimport Answer\n" },
    ],
    runs: /^error\nat 1:1 Other\.hs: Module graph contains a cycle/,
    marks: /^at 1:1 Other\.hs: Module graph contains a cycle/,
  },
  {
    name: "a page's tests of code with a module, and with a text",
    code: "import Answer\n\ntwice :: Int -> Int\ntwice = answer . answer\n",
    files: [answer, { name: "a.txt", text: "4" }],
    tests:
      'import Test.HUnit\ntests = [ "twice" ~: do { text <- readFile "a.txt"; read text @=? twice 1 } ]\n',
    runs: "ok\nok twice",
  },
  {
    name: "a page's tests of code with a module that has an error",
    code: asks,
    files: [{ ...answer, text: answer.text.replace("* 2", '* "a"') }],
    tests: "import Test.HUnit\ntests = [ 1 ~=? answer 1 ]\n",
    runs: /^error\nat 1:8 Answer\.hs:4: /,
  },
]);
