/**
 * Checks answers that no other check asks for: an output's text or its link to a line, that the
 * sentence on an exit status stands apart, and a hover or a completion from the second of the places a
 * language takes them from (the reader's own names, or the library's documentation; the conformance kit asks
 * for one), with the import it brings, and the other places that an error of the editor names. Run by `checks.answers` (docs/plan.md L94):
 *
 *   node languages/answers.check.ts <package-dir>…
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hoverText, startPackage } from "@paidia/core/conformance";
import type { Manifest, Position, ServerDiagnostic } from "@paidia/protocol";

/** How long an engine may take, on a machine that does much else. */
const PATIENCE = 120_000;

/** A question about a text, and what its answer holds. */
interface Question {
  /** `hover`, `completion` at the text's end, `problems` of the editor, or an output's id. */
  ask: string;
  text: string;
  /** The place, by the last of these characters in the text. */
  at?: string;
  says: string[];
}

/** A program that leaves a line open on the standard error and ends with status 3: the `id` keeps the two apart. */
const endsWith3 = (text: string): Question => ({
  ask: "run",
  text,
  says: ['"id":"end","data":{"stream":"stderr","text":"The program ended with exit status 3.\\n"}'],
});

const QUESTIONS: Record<string, Question[]> = {
  abella: [
    {
      ask: "hover",
      text: "Kind nat type.\nType z nat.\nDefine same : nat -> nat -> prop by\n  same N N.\nTheorem one : same z z.\nsearch.\n",
      at: "same z",
      says: ["nat -> nat -> prop"],
    },
  ],
  bqn: [{ ask: "hover", text: "2‿3⥊↕6\n", at: "⥊", says: ["Deshape", "Reshape"] }],
  clingo: [
    { ask: "hover", text: "seen(1).\nleft(X) :- seen(X).\n", at: "seen", says: ["seen/1"] },
    { ask: "completion", text: "seen(1).\n#ext", says: ["#external"] },
  ],
  clojurescript: [
    {
      ask: "hover",
      text: '(defn square\n  "The square of a number."\n  [n]\n  (* n n))\n(square 2)\n',
      at: "square 2",
      says: ["The square of a number."],
    },
  ],
  "common-lisp": [
    {
      ask: "hover",
      text: '(defun square (n)\n  "The square of a number."\n  (* n n))\n(square 2)\n',
      at: "square 2",
      says: ["The square of a number."],
    },
  ],
  csharp: [
    {
      ask: "hover",
      text: 'Console.WriteLine("a");\n',
      at: "WriteLine",
      says: ["standard output stream"],
    },
  ],
  dart: [
    {
      ask: "hover",
      text: "/// The square of a number.\nint square(int n) => n * n;\n\nvoid main() => print(square(2));\n",
      at: "square(2",
      says: ["The square of a number."],
    },
    {
      ask: "problems",
      text: "void main() {\n  var a = 1;\n  var a = 2;\n  print(a);\n}\n",
      says: ["1:6 The first definition of this name."],
    },
  ],
  egglog: [
    {
      ask: "hover",
      text: "(let $sum (+ 1 2))\n(extract $sum)\n",
      at: "extract",
      says: ["smallest representative"],
    },
  ],
  elpi: [
    {
      ask: "hover",
      text: 'pred parent o:string, o:string.\nparent "tom" "bob".\nmain :- parent "tom" X, print X.\n',
      at: "parent",
      says: ["parent", "string"],
    },
  ],
  erlang: [
    {
      ask: "hover",
      text: "main(_) -> lists:sum(lists:seq(1, 10)).\n",
      at: "seq",
      says: ["Returns a sequence of integers"],
    },
    { ask: "core", text: "main(_) -> ok.\n", says: ["'main'/1", '"mappings"'] },
  ],
  fortran: [
    {
      ask: "hover",
      text: "program main\n  implicit none\n  integer :: squares(3)\n  squares = 1\n  print *, squares\nend program main\n",
      at: "squares",
      says: ["integer", "squares"],
    },
    {
      ask: "run",
      text: "program p\n  integer :: a(2), i\n  i = 3\n  a(i) = 1\nend program p\n",
      says: ["index 3 is outside dimension 1 of `a`, 1:2", '"source":{"start":{"line":3'],
    },
    endsWith3(
      "program p\n  use iso_fortran_env\n  write (error_unit, '(a)', advance='no') 'open'\n  call exit(3)\nend program p\n",
    ),
  ],
  fsharp: [
    {
      ask: "hover",
      text: 'printfn "%A" (List.map abs [ -1 ])\n',
      at: "map",
      says: ["Builds a new collection"],
    },
  ],
  gleam: [
    {
      ask: "hover",
      text: 'import gleam/io\n\npub fn main() {\n  io.println("hi")\n}\n',
      at: "println",
      says: ["fn(String) -> Nil", "Writes a string to standard output"],
    },
  ],
  go: [
    {
      ask: "completion",
      text: "package main\n\nfunc main() {}\n\nvar upper = strings.ToUp",
      says: ['ToUpper, and elsewhere "\\nimport \\"strings\\"\\n"'],
    },
  ],
  haskell: [
    {
      ask: "hover",
      text: 'main :: IO ()\nmain = putStrLn "hi"\n',
      at: "putStrLn",
      says: ["putStrLn :: String -> IO ()"],
    },
  ],
  java: [
    { ask: "bytecode", text: 'void main() {\n    IO.println("hi");\n}\n', says: ["invokestatic"] },
    {
      ask: "run",
      text: "import java.util.concurrent.Executors;\nvoid main() {\n    Executors.newCachedThreadPool();\n}\n",
      says: ["does not have java.util.concurrent.Executors"],
    },
  ],
  logo: [
    {
      ask: "completion",
      text: "to square :side\n  repeat 4 [forward :side right 90]\nend\nsqu",
      says: ["square"],
    },
  ],
  lua: [
    { ask: "bytecode", text: 'print("a")\n', says: ["GETTABUP", '"mappings"'] },
    endsWith3('io.stderr:write("open")\nos.exit(3)\n'),
  ],
  minizinc: [
    {
      ask: "hover",
      text: "int: capacity = 9;\nvar 0..9: x;\nconstraint x <= capacity;\nsolve satisfy;\n",
      at: "capacity",
      says: ["int: capacity"],
    },
    {
      ask: "completion",
      text: 'include "cumulative.mzn";\nconstraint cumul',
      says: ["cumulative"],
    },
  ],
  nix: [{ ask: "completion", text: 'let\n  names = [ "ada" ];\nin\nnam', says: ["names"] }],
  ocaml: [
    {
      ask: "problems",
      text: 'module M : sig\n  val x : int\nend = struct\n  let x = "é"\nend\n',
      says: ["1:2 Expected declaration", "3:6 Actual declaration"],
    },
  ],
  oxcaml: [
    {
      ask: "problems",
      text: "let f (g @ once) =\n  g ();\n  g ()\n",
      says: ["has already been used at:", "1:2 here"],
    },
  ],
  prolog: [
    {
      ask: "hover",
      text: "parent(tom, bob).\n?- parent(tom, X).\n",
      at: "parent",
      says: ["parent/2", "parent(tom, bob)."],
    },
  ],
  python: [endsWith3('import sys\nsys.stderr.write("open")\nsys.exit(3)\n')],
  r: [endsWith3('cat("open", file = stderr())\nquit(status = 3)\n')],
  ruby: [endsWith3('$stderr.print "open"\nexit 3\n')],
  scheme: [
    {
      ask: "hover",
      text: "(display 1)\n",
      at: "display",
      says: ["(display obj [port])"],
    },
    {
      ask: "expand",
      text: "(define-syntax swap!\n  (syntax-rules ()\n    ((_ a b) (let ((tmp a)) (set! a b) (set! b tmp)))))\n(define x 1)\n(define y 2)\n(swap! x y)\n",
      at: "swap!",
      says: ["(lambda (tmp)"],
    },
  ],
  smtlib: [
    { ask: "hover", text: "(check-sat)\n", at: "check-sat", says: ["unsat"] },
    { ask: "completion", text: "(get-uns", says: ["get-unsat-core"] },
  ],
  sml: [
    {
      ask: "types",
      text: "fun double n = n * 2\nval six = double 3\n",
      says: ["val double : int -> int", "val six : int"],
    },
  ],
  sql: [
    {
      ask: "hover",
      text: "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\nSELECT name FROM users;\n",
      at: "users",
      says: ["name", "TEXT"],
    },
    {
      ask: "completion",
      text: "CREATE TABLE users (id INTEGER);\nSELECT * FROM us",
      says: ["users"],
    },
    {
      ask: "schema",
      text: "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\n",
      says: ["users", "name TEXT NOT NULL"],
    },
  ],
  typescript: [
    { ask: "js", text: 'const greeting: string = "hi";\n', says: ["const greeting = "] },
    {
      ask: "problems",
      text: 'interface P {\n  a: number;\n}\nexport const p: P = { a: "one" };\n',
      says: ["1:2 The expected type comes from property 'a'"],
    },
  ],
  zig: [
    endsWith3(
      'const std = @import("std");\npub fn main() void {\n    std.debug.print("open", .{});\n    std.process.exit(3);\n}\n',
    ),
    {
      ask: "problems",
      text: "pub fn main() void {\n    const x = 1;\n    const x = 2;\n    _ = x;\n}\n",
      says: ["1:10 previous declaration here"],
    },
  ],
};

const placeAt = (text: string, offset: number): Position => {
  const lines = text.slice(0, offset).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
};

interface Completion {
  label: string;
  additionalTextEdits?: { newText: string }[];
}

/** A choice of the list, and what choosing it writes elsewhere in the text: an import. */
const offered = ({ label, additionalTextEdits = [] }: Completion) =>
  [label, ...additionalTextEdits.map(({ newText }) => JSON.stringify(newText))].join(
    ", and elsewhere ",
  );

async function answer(
  pkg: Awaited<ReturnType<typeof startPackage>>,
  { ask, text, at }: Question,
): Promise<string> {
  const textDocument = { uri: pkg.open(text) };
  const position = placeAt(text, at === undefined ? text.length : text.lastIndexOf(at));
  if (ask === "hover") {
    const got = (await pkg.request(
      "textDocument/hover",
      { textDocument, position },
      { timeoutMs: PATIENCE },
    )) as { contents: Parameters<typeof hoverText>[0] } | null;
    return got === null ? "" : hoverText(got.contents);
  }
  if (ask === "completion") {
    const got = (await pkg.request(
      "textDocument/completion",
      { textDocument, position },
      { timeoutMs: PATIENCE },
    )) as { items: Completion[] } | Completion[] | null;
    return (Array.isArray(got) ? got : (got?.items ?? [])).map(offered).join("\n");
  }
  if (ask === "problems") {
    const found = await pkg.diagnostics(textDocument.uri, { timeoutMs: PATIENCE });
    return (found as ServerDiagnostic[])
      .flatMap(({ message, relatedInformation = [] }) => [
        message,
        ...relatedInformation.map(({ location: { uri, range }, message }) => {
          const { line, character } = range.start;
          return `${uri === textDocument.uri ? `${line}:${character}` : uri} ${message}`;
        }),
      ])
      .join("\n");
  }
  const { items } = await pkg.produce(
    {
      output: ask,
      textDocument,
      trigger: ask === "run" ? "run" : "demand",
      ...(at === undefined ? {} : { position }),
    },
    { timeoutMs: PATIENCE },
  );
  // Each text as it is, then the whole, which holds the links to the lines.
  return [...items.map(({ data }) => (data as { text?: string } | null)?.text ?? "")]
    .concat(JSON.stringify(items))
    .join("\n");
}

let failed = false;
for (const dir of process.argv.slice(2)) {
  const { id } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
  const questions = QUESTIONS[id];
  if (questions === undefined) throw new Error(`${id}: no question`);
  const pkg = await startPackage(dir);
  for (const question of questions) {
    const { ask, says } = question;
    const began = performance.now();
    let got = "";
    // An editor may answer before its types are loaded.
    do {
      if (got !== "") await new Promise((resolve) => setTimeout(resolve, 200));
      got = (await answer(pkg, question)) || "nothing";
    } while (
      (ask === "hover" || ask === "completion") &&
      !says.every((text) => got.includes(text)) &&
      performance.now() - began < PATIENCE / 4
    );
    const missing = says.filter((text) => !got.includes(text));
    failed ||= missing.length > 0;
    const seconds = ((performance.now() - began) / 1000).toFixed(1);
    console.log(
      missing.length === 0
        ? `ok   ${id}: ${ask} (${seconds} s)`
        : `FAIL ${id}: ${ask}: no ${JSON.stringify(missing)} in ${got.slice(0, 2000)}`,
    );
  }
  await pkg.close();
}
process.exit(failed ? 1 : 0);
