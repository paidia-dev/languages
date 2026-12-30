# The languages

What each language of this repository can do in a playground, and what it cannot. If you know which
one you want, look for its name below: every language has an entry of the same form. If you look for
a feature, such as tests or input, [compare them all](#compare-the-languages).

To put one on a page, follow [the README](../README.md#use-them-on-a-site). To give one libraries of
your own, see [nix.md](nix.md).

- [Languages for general use](#languages-for-general-use):
  [C](#c), [C++](#cpp), [C#](#csharp), [Dart](#dart), [Fortran](#fortran), [Go](#go), [Java](#java),
  [JavaScript](#javascript), [Lua](#lua), [PHP](#php), [Python](#python), [R](#r), [Ruby](#ruby),
  [Rust](#rust), [Scala](#scala), [TypeScript](#typescript), [Zig](#zig)
- [Functional languages](#functional-languages):
  [ClojureScript](#clojurescript), [Common Lisp](#common-lisp), [Effekt](#effekt), [Elixir](#elixir),
  [Erlang](#erlang), [F#](#fsharp), [Gleam](#gleam), [Haskell](#haskell), [Idris 2](#idris2), [Koka](#koka),
  [OCaml](#ocaml), [OxCaml](#oxcaml), [Scheme](#scheme), [Standard ML](#sml)
- [Array languages, Forth and Logo](#array-languages-forth-and-logo):
  [BQN](#bqn), [Uiua](#uiua), [Forth](#forth), [Logo](#logo)
- [Web pages and documents](#web-pages-and-documents):
  [HTML](#html), [CSS](#css), [Typst](#typst)
- [Diagrams and shaders](#diagrams-and-shaders):
  [Graphviz](#dot), [D2](#d2), [DBML](#dbml), [GLSL](#glsl)
- [Shell, queries and configuration](#shell-queries-and-configuration):
  [jq](#jq), [Nix](#nix), [Shell](#shell), [SQL](#sql)
- [Assembly and compiler languages](#assembly-and-compiler-languages):
  [ARM](#arm64), [MIPS](#mips), [RISC-V](#riscv), [x86-64 in NASM's syntax](#x86-64),
  [x86-64 in GNU's](#x86-64-gas), [LLVM IR](#llvm-ir), [WebAssembly](#wat)
- [Logic programming and solvers](#logic-programming-and-solvers):
  [Clingo](#clingo), [egglog](#egglog), [Elpi](#elpi), [MiniZinc](#minizinc), [Prolog](#prolog),
  [SMT-LIB](#smtlib)
- [Proof assistants](#proof-assistants):
  [Abella](#abella), [Agda](#agda), [Lean 4](#lean), [Rocq](#rocq), [Rocq with MathComp](#rocq-server),
  [Rzk](#rzk), [Twelf](#twelf)
- [Logic and λ-calculus](#logic-and-λ-calculus):
  [logic](#logic), [linear logic](#linear-logic), [modal logic](#modal-logic), [λ-calculus](#lambda),
  [calculi](#calculus)
- [Games](#games):
  [chess](#chess), [Go](#go-game)
- [Music, stories and prose](#music-stories-and-prose):
  [AlphaTex](#alphatex), [Ink](#ink), [English prose](#english)
- [Science and formulas](#science-and-formulas):
  [Formulas (LaTeX)](#latex-math), [Molecules (SMILES)](#smiles), [OpenQASM](#openqasm),
  [Python with Manim](#python-manim), [Q#](#qsharp)
- [Data, rules and messages](#data-rules-and-messages):
  [Beancount](#beancount), [Catala](#catala), [Cedar](#cedar), [GitHub Actions](#github-actions),
  [MessageFormat 2](#messageformat), [SPARQL](#sparql)

Then, for all languages: [input, files, sessions and tests](#input-files-sessions-and-tests), and
[titles in the reader's language](#in-the-readers-language).

## How to read an entry

Under its heading an entry has the names that a page can give the language, as in
`<paidia-playground language="python">`, and then the version. The first name is also that of the npm
package (`@paidia/lang-python`) and of the build with Nix (`nix build .#python`).

A line that is missing means that the language does not have it.

| Line | What it says |
|---|---|
| **Editor** | what the editor knows while the reader types |
| **Outputs** | what a playground can show besides the code, by the titles of the tabs |
| **Input** | how a program reads the standard input and the arguments that the page or the reader gives, and whether it can stop and wait until the reader types a line |
| **Files** | how a program uses the files that a page puts beside the code |
| **Tests** | how you write the hidden tests of an exercise |
| **Session** | what the playgrounds of one session share, as the cells of a notebook do |
| **Libraries** | what a site can add when it builds the package with Nix |
| **Limits** | what is not there, or works otherwise than you may expect |
| **Download** | what a reader's browser fetches |

### Downloads

The size counts a run and the editor together. A reader who only runs programs downloads less in most
languages, because a language server in a worker of its own comes only when they turn to the editor.
Parts that few programs need come later still, when a program first asks for one. An entry names them
as "more" if they are larger than 0.2 MB.

Sizes are for a host that compresses scripts, WebAssembly and JSON (brotli). Data files are stored
compressed, so they are as small on any host.

### Browsers and phones

The languages are tested in the engines of Chrome, Firefox and Safari. These need more than the
others:

- **Elixir** runs in Chrome and Edge. Firefox and Safari run it only on a page that your site
  isolates ([threads](https://github.com/paidia-dev/paidia/blob/main/docs/hosts.md#threads)).
- **Erlang** runs everywhere, but outside Chrome and Edge on a smaller virtual machine.
- **Scala** is far too slow in Safari.
- **Haskell and Go** take about 1 GB of memory, perhaps too much for a phone. **Scala** takes about
  1.5 GB, too much for most phones.
- **Rocq with MathComp and Lean** run on a server of your site, not in the browser.

"With JSPI" means a browser that can suspend a program: Chrome and Edge from version 137, Firefox from
153, Safari from 27.

### Network and files

By default no program reaches the network. Where a program can write files, they are in memory and
gone after the run, or with the session.

## Languages for general use

<a id="c"></a>
### C

`c`, `c23` · LLVM 23.1.8

LLVM's own clang and lld compile the program to WebAssembly in the browser, and it runs there. It is
C23 with the C library wasi-libc.

- **Editor:** clangd, LLVM's language server, with [JSPI](#browsers-and-phones): errors and warnings with notes and quick
  fixes, hover, completion, signature help, inlay hints, definitions, references, rename and formatting.
  Without JSPI it is clang: errors and warnings, quick fixes, hover, completion and signature help.
- **Outputs:** Output; Compile, clang's messages; WebAssembly; LLVM IR; Preprocessed, the source after
  the preprocessor; Memory layout, a picture of each struct and union with its members and its padding.
- **Input:** `scanf`, `fgets`; arguments in the `argv` of `main`. A program can also wait for a line from the
  reader, with [JSPI](#browsers-and-phones).
- **Files:** `#include "greet.h"`. A `greet.c` is compiled and linked with the program at a run, and its
  errors stand in the output. `#embed "stock.txt"` and `fopen("stock.txt")` take any file.
- **Limits:** a program has 32 bits, so a `long` has 4 bytes. An overflow, an index outside a declared
  array, a null pointer, a division by zero or memory freed twice ends it with a message. A use after
  `free`, an index past what `malloc` gave or an uninitialised variable is not found.
- **Download:** 20.2 MB, 6.8 MB of it for the editor.

<a id="cpp"></a>
### C++

`cpp`, `cxx`, `cplusplus` · LLVM 23.1.8

The same compiler as for C: C++26 with LLVM's library libc++, exceptions and `import std`.

- **Editor:** as for C.
- **Outputs:** Output; Compile, clang's messages; WebAssembly; LLVM IR; Preprocessed; Memory layout, in which a
  class has the pointer to its virtual functions and the members of its bases too.
- **Input:** `std::cin`; arguments in the `argv` of `main`. A program can also wait for a line from the
  reader, with [JSPI](#browsers-and-phones).
- **Files:** `#include "greet.h"`. A `greet.cpp` (also `.cc`, `.cxx`) is compiled and linked with the
  program at a run, and its errors stand in the output. `#embed` and `fopen` take any file.
- **Limits:** a program has 32 bits, so a `long` has 4 bytes. What ends a C program with a message does
  so here, and so does an index outside a vector. A use after `delete`, an iterator that is no longer
  valid or an uninitialised variable is not found.
- **Download:** 21.3 MB, and 17.1 MB more for a program with `import std`.

<a id="csharp"></a>
### C#

`csharp`, `cs`, `c-sharp` · 15, .NET 11.0.1

Roslyn, .NET's own compiler, and .NET 11 with its whole class library, on Microsoft's build of the
runtime for WebAssembly.

- **Editor:** Roslyn's services: errors and warnings with their codes, hover with .NET's documentation,
  completion, signature help, references, formatting, and definitions and rename of the program's own names. A
  type of .NET's library brings the `using` that it needs, in completion and as a quick fix.
- **Outputs:** Output; IL, the program in .NET's intermediate language.
- **Input:** `Console.ReadLine`; arguments in `args`.
- **Libraries:** [NuGet packages and code of your own](nix.md#c-and-f).
- **Limits:** a page has one thread, on which tasks and timers take turns. There is no `new Thread`, no
  process and no network.
- **Download:** 15.5 MB.

<a id="dart"></a>
### Dart

`dart` · 3.14.5

Dart's own compiler, which makes WebAssembly: 64-bit integers, futures, streams and timers, and files in
memory. An error shows its calls, in Safari without their lines.

- **Editor:** Dart's own language server: the analyzer's errors and warnings with quick fixes, hover with
  documentation, completion, signature help, inlay hints, definitions, references, rename and formatting.
- **Outputs:** Output.
- **Input:** `stdin.readLineSync()`; arguments in the `List<String>` of `main`.
- **Libraries:** [packages from pub.dev and code of your own](nix.md#dart).
- **Limits:** no packages from pub.dev but those that a site adds, no Flutter, no isolates and no network.
- **Download:** 4.8 MB: 2.0 MB for the editor, 2.7 MB for a run.

<a id="fortran"></a>
### Fortran

`fortran`, `f90`, `flang` · LLVM 23.1.8

Flang, LLVM's own Fortran compiler, compiles the program to WebAssembly: free form, Fortran 2018 and some
of 2023, with files in memory.

- **Editor:** Flang: errors and warnings, hover with declarations, completion, definitions and highlights. A
  syntax error hides every other error, the type errors before it too.
- **Outputs:** Output; Syntax tree; Flang's IR, its own intermediate code; LLVM IR; WebAssembly.
- **Input:** `read (*, *)`; arguments by `get_command_argument`. A program can also wait for a line from the
  reader, with [JSPI](#browsers-and-phones).
- **Libraries:** [modules, published ones and your own](nix.md#fortran).
- **Limits:** an index outside an array, shapes that do not match, an array that is not allocated or a
  pointer without a target ends the program with a message. A variable without a value or an integer that
  overflows does not. Flang does not compile coarrays and derived types with length parameters yet.
- **Download:** 12.3 MB, nearly all of it the compiler.

<a id="go"></a>
### Go

`go`, `golang` · 1.27.5

Go's own compiler and linker, with the whole standard library. Goroutines share one thread: one that
computes gives way to no other until it waits.

- **Editor:** gopls 0.25.0, Go's language server: errors, the checks of `go vet` and staticcheck, hover with
  documentation, completion with imports, signature help, inlay hints, definitions (also in the standard
  library), references, rename, formatting and code actions.
- **Outputs:** Output; Assembly, the compiler's; Optimizer, what the compiler decided.
- **Input:** `os.Stdin`; arguments in `os.Args`. A program can also wait for a line from the reader.
- **Tests:** `func TestX(t *testing.T)`, `func ExampleX()` with `// Output:`, or `func FuzzX(f *testing.F)` on
  the values it adds, in a file of the program's package. `go vet`, which `go test` asks first, does not
  run.
- **Libraries:** [modules, published ones and your own](nix.md#go).
- **Limits:** one file, no network and no modules from it. It takes about 1 GB of memory, perhaps too much for
  a phone.
- **Download:** 27.3 MB, about 14 MB of it for the editor. Up to 13.5 MB more for packages of the standard
  library that few programs need.

<a id="java"></a>
### Java

`java` · 25

OpenJDK's own `javac` compiles the program, and TeaVM 0.17.1 makes WebAssembly of the class files. The
class library is TeaVM's, with OpenJDK's collections: most of `java.lang`, `java.util` and `java.time`.

- **Editor:** the same `javac`: errors and warnings; completion of class names, with their import, and of
  what follows one (`Math.`), but not after a value. There is no hover.
- **Outputs:** Output; Bytecode, that of the class files.
- **Input:** `Scanner`, `IO.readln`, `System.in`; arguments in the `String[]` of `main`. A program can also
  wait for a line from the reader.
- **Files:** the classes of a `.java` file, in the unnamed package or, from `shapes/Round.java`, in
  `package shapes`. `Files.readString(Path.of("stock.txt"))` reads any other file.
- **Tests:** a method with `@Test`, with JUnit 5's assertions, `@BeforeEach` and its like, and `@Nested`.
- **Limits:** no thread pools, virtual threads, `ScopedValue`, stream gatherers or network. Threads take
  turns, so a loop that waits for another thread never ends unless it sleeps or yields
  (`Thread.yield()`, `Thread.onSpinWait()`). A few results differ from Java's.
- **Download:** 4.3 MB.

<a id="javascript"></a>
### JavaScript

`javascript`, `js` · TypeScript 6.0.3

The browser's own engine runs the program as a module, with workers of its own whose console is in the
output. An error shows its calls, properties and causes as Node.js prints them, and is marked at its line.

- **Editor:** TypeScript's language service: the errors that keep a program from starting, such as a second
  `let a`; misspelt names, with a quick fix; hover, completion, definitions, references, rename, signature
  help, inlay hints and formatting. It checks no types.
- **Outputs:** Output.
- **Input:** `prompt()`; arguments in `process.argv`.
- **Files:** `import { greet } from "./greet.js"`; a `.json` file gives its value. Write the name out, also in
  `import(…)`. Two files cannot import each other, except through `import(…)`.
- **Tests:** `test(name, fn)` of `node:test`, with `node:assert`.
- **Libraries:** [npm packages and code of your own](nix.md#javascript-and-typescript).
- **Limits:** no page to change (the DOM), no network and none of Node.js's modules. Workers are classic
  ones, from `blob:` addresses.
- **Download:** 1.2 MB.

<a id="lua"></a>
### Lua

`lua` · 5.5.1

Lua itself, built to WebAssembly.

- **Editor:** errors from Lua's own parser; hover and completion of the standard library; definitions of the
  text's functions, fields and variables.
- **Outputs:** Output; Diagram and Steps, the first thousand, each a statement with the variables of the program and of
  the calls under way, as boxes and as text; Bytecode, the listing with each instruction linked to its line.
- **Input:** `io.read`; arguments in `arg`.
- **Libraries:** [Lua modules, published ones and your own](nix.md#lua).
- **Limits:** no files, no other programs, no network and no libraries in C. Steps show no `<const>` whose value Lua
  knows before the program runs, since there is no variable then.
- **Download:** 0.14 MB.

<a id="php"></a>
### PHP

`php` · 8.6.1

PHP's own command line, built to WebAssembly as php.net builds it for its manual, with 64-bit integers. A web
page that a program prints is drawn below its text, or alone.

- **Editor:** errors from PHP's own parser, as `php -l` finds them, at the token where it stopped; hover and
  completion from PHP's own declarations and the text's, and definitions of the text's.
- **Outputs:** Output.
- **Input:** `STDIN`, `php://stdin`; arguments in `$argv`.
- **Limits:** mbstring, iconv, DOM, bcmath, sessions, PDO with SQLite and others are there; intl, gd, zlib,
  sodium, openssl, gmp, curl and mysqli are not. There is no network, no other program, no thread and no
  fiber.
- **Download:** 3.5 MB.

<a id="python"></a>
### Python

`python`, `py`, `python3` · 3.14.2, Pyodide 314.0.8, ty (Ruff 0.17.8)

CPython 3.14, built to WebAssembly by the project Pyodide, with the standard library and its time zones. In
a notebook a value that has HTML of its own (`_repr_html_`) is shown as that.

- **Editor:** ty, Astral's type checker: errors, with the import that a name needs as a quick fix; hover,
  completion, definitions, references, rename, signature help and inlay hints, with the types of the packages
  that a site adds. Ruff formats.
- **Outputs:** Output, with matplotlib's figures and a [turtle's drawing](#python-turtle) as images; Diagram and Steps, the first
  thousand, each a statement with the variables of the program and of the calls under way, as boxes and as text; Bytecode, as
  `dis` prints it; Syntax tree, that of `ast`. In
  the last two each part leads to its place in the program, and neither runs it.
- **Input:** `input()`, `sys.stdin`; arguments in `sys.argv`. A program can also wait for a line from the
  reader, with [JSPI](#browsers-and-phones).
- **Files:** `import greet` for `greet.py`, `import shapes.round` for `shapes/round.py`; `open("stock.csv")`
  for any file.
- **Tests:** a function `test_…` with `assert`, or the methods of a `unittest.TestCase`.
- **Session:** keeps names, imports, files in the program's directory and tasks that still run. A cell also
  shows the value of its last line, figures and what its turtles drew.
- **Libraries:** `turtle` and the rest of the standard library; [numpy, Pillow, matplotlib and sympy](nix.md#python). A
  program installs one by importing it.
- **Limits:** no threads, processes, network or tkinter. A turtle's drawing is a still picture. Steps show a cell of a notebook as a program of its own, and
  neither the files beside the code nor what happens inside a lambda or a comprehension.
- **Download:** 10.1 MB, 5.5 MB of it for the editor. numpy, Pillow and matplotlib are 13 MB more, and `turtle` 45 KB,
  each when a program first imports it.

<a id="python-turtle"></a>
**Drawing with `turtle`.** The module is Python's own, so a program from a course that only draws runs as it is. The
drawing appears at `done()`, `mainloop()`, `exitonclick()` or `bye()`, or else at the end of the program or the cell:

```python
import turtle

for _ in range(36):
    turtle.forward(100)
    turtle.right(170)
turtle.done()
```

- The picture is as large as the drawing. After `setup()` it is as large as that window, and what lies outside is cut off.
- The paper is white, also on a dark page; `bgcolor()` changes it.
- A screen reader hears how many lines and dots there are and what is written, or the `title()` that the program gives.
- `textinput()` and `numinput()` read a line of the program's input.
- Nothing moves, and no click, key or timer calls a function. A program that asks for one is told so, once. One that
  draws in a loop without an end shows no picture before its time is up.
- The width of written words is estimated, so after `write(…, move=True)` the turtle stands somewhat too far to the right.
- Images from files, as in `bgpic("sky.gif")`, and `save()` are errors.

<a id="r"></a>
### R

`r`, `rscript` · 4.6.2

R itself, built to WebAssembly with the patches of the project webR, with the packages that belong to R.

- **Editor:** syntax errors from R's own parser; hover from R's help; completion of R's functions, their
  arguments and the text's names.
- **Outputs:** Output, with plots as SVG; Syntax tree.
- **Input:** `file("stdin")`, `readline()`; arguments by `commandArgs(TRUE)`.
- **Files:** `read.csv("scores.csv")` and `source("greet.R")`, as in a directory.
- **Libraries:** [CRAN's packages, such as ggplot2, dplyr and MASS, and your own](nix.md#r).
- **Limits:** no network, no other programs, and no help pages but in the editor. A plot has boxes in place of
  Chinese, Japanese and Korean text.
- **Download:** 16.2 MB. ggplot2 and dplyr are 10 MB more, all of R's recommended packages 12 MB, each when a
  program first names it.

<a id="ruby"></a>
### Ruby

`ruby`, `rb` · 4.1.0

CRuby itself, built to WebAssembly, with most of its standard library and minitest.

- **Editor:** syntax errors and warnings from Ruby's own parser; hover with signatures, documentation and
  inferred types, and completion, from the tools that Ruby ships (TypeProf, RBS, irb); definitions of the
  program's own names.
- **Outputs:** Output; Diagram and Steps, the first thousand, each a statement with the variables of the program and of
  the calls under way, as boxes and as text; Types, those that TypeProf infers; Bytecode; Syntax tree.
- **Input:** `gets`; arguments in `ARGV`. A program can also wait for a line from the reader, with
  [JSPI](#browsers-and-phones).
- **Tests:** Minitest: `def test_…` in a `Minitest::Test`, or `it` in a `describe`.
- **Libraries:** [gems without a part in C, and code of your own](nix.md#ruby).
- **Limits:** no threads, `Timeout`, processes, network or time zones. Only some 450 fibers, or enumerators
  read with `next`, can be open at once. Steps do not go into a block that is on the line of its statement.
- **Download:** 3.1 MB.

<a id="rust"></a>
### Rust

`rust`, `rs` · 1.101.0

Rust is checked and does not run, because every build of its compiler for browsers needs threads. The button says
**Activate** in place of Run: it starts the editor's checks.

- **Editor:** rust-analyzer, over the sources of the standard library: errors, hover, completion, definitions
  (also in the standard library), references, rename, signature help and inlay hints.
- **Outputs:** Expand macro, for the macro at the cursor, when the reader presses Refresh.
- **Limits:** no Run and no formatter. A site's build (`paidia pages`) leaves a Rust playground as it is and says so: it
  finds no mistake in the code. The editor finds many mistakes in names, types and traits, but not all.
  Ownership, borrows and lifetimes, variables without a value, private names, operators that a type does not
  have and most of rustc's warnings are among what it does not check. **So a program without a mark may still
  not compile.**
- **Download:** 4.5 MB.

<a id="scala"></a>
### Scala

`scala` · 3.9.0-RC3

Scala's own compiler, in EPFL's build for WebAssembly. It links the program with Scala.js to JavaScript,
which then runs.

- **Editor:** the same compiler: errors and warnings; completion of class names, with their import, and of
  what follows one (`List.`), but not after a value. There is no hover.
- **Outputs:** Output.
- **Input:** no standard input. Arguments are the parameters of a `@main` method, or the `Array[String]` of
  `main`.
- **Libraries:** [libraries for Scala.js, and code of your own](nix.md#scala).
- **Limits:** needs [JSPI](#browsers-and-phones), and is far too slow in Safari. Of Java's library there is what Scala.js has, so no
  `java.time`. It takes about 1.5 GB of memory, too much for most phones.
- **Download:** 13.2 MB, and 10.9 MB more for a program that uses a quoted macro.

<a id="typescript"></a>
### TypeScript

`typescript`, `ts` · 7.1.2

TypeScript's official WebAssembly build turns the program into JavaScript, which runs as
[JavaScript](#javascript) does. It also runs when it has type errors, as in Node.js.

- **Editor:** TypeScript's own language server, with [JSPI](#browsers-and-phones): errors under the strict settings, hover,
  completion, signature help, inlay hints, rename, references, formatting and code actions. Without JSPI
  there are errors, completion, hover and inlay hints.
- **Outputs:** Output; JavaScript, what the program was turned into.
- **Input:** `prompt()`; arguments in `process.argv`.
- **Files:** as for JavaScript, and `./greet.ts` too.
- **Tests:** `test(name, fn)` of `node:test`, with `node:assert`. Here a type error counts as a failure.
- **Libraries:** [npm packages with types, and code of your own](nix.md#javascript-and-typescript).
- **Limits:** as for JavaScript.
- **Download:** 10 MB.

<a id="zig"></a>
### Zig

`zig` · 0.17.1

Zig's own compiler, which makes WebAssembly itself, with the whole standard library. The program is built in
Debug mode: a panic, or an error that leaves `main`, shows the places it came through.

- **Editor:** ZLS, Zig's language server: errors, those of types from the compiler; hover, completion,
  signature help, inlay hints, semantic colours, definitions, references, rename and formatting.
- **Outputs:** Output; WebAssembly, beside the code; AIR and ZIR, Zig's own forms of a program.
- **Input:** `std.Io.File.stdin()`; arguments in `init.minimal.args` of `main`. A program can also wait for a
  line from the reader, with [JSPI](#browsers-and-phones).
- **Files:** `@import("stats.zig")`, `@embedFile("readings.txt")`.
- **Tests:** a `test` block, in the code itself.
- **Libraries:** [packages with a `build.zig`, and code of your own](nix.md#zig).
- **Limits:** no threads, no network and no C code.
- **Download:** 4.4 MB, 2.4 MB of it the library.

## Functional languages

<a id="clojurescript"></a>
### ClojureScript

`clojurescript`, `cljs` · 1.12.145

ClojureScript's own compiler, which compiles itself: the whole language with macros, promises (`^:async`,
`await`), `clojure.string`, `set`, `walk`, `edn`, `data`, `zip`, `cljs.test`, `pprint` and `spec`.

- **Editor:** the compiler's errors and warnings, without running the program or its macros; hover and
  completion with ClojureScript's documentation; definitions.
- **Outputs:** Output.
- **Input:** `js/prompt`; arguments in `*command-line-args*`.
- **Tests:** `(deftest name (is (= expected actual)))` of `cljs.test`.
- **Limits:** this is not Clojure on the JVM: numbers are JavaScript's, a character is a string, and there are
  no Java classes, threads, agents or refs. It has no alias `clojure`, under which a program could
  print something else without a word. If you teach Clojure, tell your readers so and link
  [ClojureScript's differences](https://clojurescript.org/about/differences). A site cannot add libraries.
- **Download:** 0.5 MB.

<a id="common-lisp"></a>
### Common Lisp

`common-lisp`, `lisp`, `cl`, `ecl` · ECL 26.5.5

Embeddable Common Lisp (ECL), built to WebAssembly: the ANSI standard with bignums, ratios, conditions and
restarts, CLOS and `loop`. A run shows what the program prints and the values of its forms.

- **Editor:** ECL's own reader and compiler, without running the program: syntax errors, names that nothing
  defines, wrong numbers of arguments to the standard's functions; hover and completion with ECL's
  documentation; definitions.
- **Outputs:** Output; Expanded, the macro at the cursor; Bytecode, that of a function.
- **Input:** `read-line`; arguments in `ext:*unprocessed-ecl-command-args*`, after the program's name. A
  program can also wait for a line from the reader.
- **Libraries:** [files of your own](nix.md#common-lisp).
- **Limits:** no C compiler, threads, sockets or ASDF. Calls nest less deep than natively: about 11,000, and
  through `mapcar` 1,500.
- **Download:** 1.3 MB.

<a id="effekt"></a>
### Effekt

`effekt` · 0.91.0

Effekt's own compiler, which makes JavaScript.

- **Editor:** the same compiler: errors with its notes and help, hover with types and documentation (also in
  a program with type errors), completion, and definitions of the program's declarations.
- **Outputs:** Output.
- **Libraries:** [modules of your own](nix.md#koka-and-effekt).
- **Download:** 0.7 MB.

<a id="elixir"></a>
### Elixir

`elixir`, `ex`, `exs` · 1.20.5

Elixir's own compiler and library, with Logger, EEx and ExUnit, on the BEAM, Erlang's own virtual machine.

- **Editor:** syntax errors from Elixir's parser while the reader types, the compiler's errors and warnings
  with a run; hover and completion from Elixir's documentation; definitions of the program's functions;
  formatting by Elixir's formatter.
- **Outputs:** Output; Quoted expression, the program's syntax tree.
- **Input:** `IO.gets/1`; arguments by `System.argv/0`. A program can also wait for a line from the reader.
- **Tests:** ExUnit: `test "…"` in a module with `use ExUnit.Case`.
- **Limits:** runs in Chrome and Edge. Firefox and Safari run it only on a page that your site
  [isolates](https://github.com/paidia-dev/paidia/blob/main/docs/hosts.md#threads). There is no Mix, so no
  packages and no projects.
- **Download:** 3.8 MB.

<a id="erlang"></a>
### Erlang

`erlang`, `erl` · 29.0.6

OTP's own compiler and standard library. In Chrome and Edge, and on a page that your site isolates, they run on
the BEAM, OTP's own virtual machine. Elsewhere they run on AtomVM, a smaller one.

- **Editor:** the same compiler: its errors and warnings; hover and completion from OTP's documentation;
  definitions of the program's functions.
- **Outputs:** Output; Core Erlang; BEAM assembly.
- **Input:** `io:get_line/1`; arguments in the argument of `main/1`. A program can also wait for a line from
  the reader.
- **Tests:** EUnit: a function `…_test()` with `?assertEqual(Expected, main:f(…))`, or `…_test_()`.
- **Limits:** AtomVM lacks regular expressions, integers of more than 256 bits, files and some of `ets`, and
  a program of 100 lines takes several seconds to start there.
- **Download:** 2.9 MB on the BEAM, 2.0 MB on AtomVM.

<a id="fsharp"></a>
### F#

`fsharp`, `fs`, `f-sharp` · 11, .NET 11.0.1

F#'s own compiler and core library, on the same .NET as [C#](#csharp).

- **Editor:** the compiler's own service: errors and warnings with their codes, hover with types and
  documentation, completion, signature help, references, and definitions and rename of the program's own names. A
  type of .NET's library brings the `open` that it needs, in completion and as a quick fix. Quick fixes also
  correct misspelt names.
- **Outputs:** Output; Types, those that F# infers; IL, .NET's intermediate language.
- **Input:** `stdin.ReadLine`, `Console.ReadLine`; arguments in the argument of the `[<EntryPoint>]` function.
- **Libraries:** [NuGet packages and code of your own](nix.md#c-and-f).
- **Limits:** a page has one thread, on which `async` and tasks take turns. There is no `new Thread`, no
  process and no network.
- **Download:** 15.5 MB.

<a id="gleam"></a>
### Gleam

`gleam` · 1.19.2

Gleam's own compiler, which makes JavaScript, with `gleam_stdlib` 1.3.2. A run shows the compiler's warnings,
and marks where the program failed.

- **Editor:** Gleam's own language server: errors and warnings with hints, hover with types and
  documentation, completion, signature help, definitions, references, rename, formatting and code actions.
- **Outputs:** Output; JavaScript and Erlang, the code that Gleam makes.
- **Tests:** a public function `…_test`, with `assert`, in a module that imports `main`.
- **Libraries:** [Hex packages and modules of your own](nix.md#gleam).
- **Download:** 1.4 MB.

<a id="haskell"></a>
### Haskell

`haskell`, `hs` · GHC 9.14.1.20261206

GHC itself, built to WebAssembly. It runs the program in its bytecode interpreter, Template Haskell included.

- **Editor:** GHC: errors and warnings, hover with types, completion of the names in scope with their types,
  and definitions of the module's names.
- **Outputs:** Output; Compile, GHC's own messages.
- **Input:** `getLine`, `getContents`; arguments by `getArgs`.
- **Files:** `import Shapes.Round` for `Shapes/Round.hs`; `readFile "stock.txt"` for any file.
- **Tests:** a list `tests`, in HUnit's notation.
- **Libraries:** [Hackage packages such as lens and optics, and cabal packages of your own](nix.md#haskell).
- **Limits:** takes about 1 GB of memory, perhaps too much for a phone.
- **Download:** 36 MB; 43 MB with lens and optics.

<a id="idris2"></a>
### Idris 2

`idris2`, `idris` · 0.8.0

Idris's own compiler, on Chez Scheme 10.4.1, with the packages `prelude`, `base`, `contrib` and `linear`. A run
compiles `main` to Scheme, as Idris does by default.

- **Editor:** idris2-lsp: the compiler's errors and warnings, hover with documentation, completion,
  definitions, signature help, semantic colours, and code actions for case split and proof search.
- **Outputs:** Output; Holes, the goal and context of each, with the detail of each name; Type and Value, those
  of a selection; JavaScript, the program as Idris makes it.
- **Input:** `getLine`; arguments by `getArgs`.
- **Libraries:** [Idris packages and modules of your own](nix.md#idris-2).
- **Download:** 7.0 MB, 2.3 MB of it the libraries.

<a id="koka"></a>
### Koka

`koka`, `kk` · 3.3.0-dev-d370c01

Koka's own compiler (commit `d370c01` of its branch `dev`), which makes JavaScript. It warns of a function
marked `fip` or `fbip` that is not.

- **Editor:** Koka's own language server: the compiler's errors and warnings, hover and completion.
- **Outputs:** Output; Compiler, its own messages.
- **Input:** `readline` of `std/os/readline`.
- **Libraries:** [modules of your own](nix.md#koka-and-effekt).
- **Limits:** a known mistake of the compiler puts wrong JavaScript in place of some self tail calls. Run
  refuses such a program, and says so.
- **Download:** 5.7 MB.

<a id="ocaml"></a>
### OCaml

`ocaml`, `ml` · 5.5.2

OCaml's toplevel, compiled to WebAssembly, or to JavaScript for a browser without WebAssembly's garbage
collector. It has effect handlers, files in memory, and the libraries Check and QCheck.

- **Editor:** Merlin: types, errors, completion, signature help, and a code action that writes the cases of a match;
  definitions, references and rename of the program's own names.
- **Outputs:** Output, with the toplevel's answers.
- **Input:** `read_line`, `stdin`; arguments in `Sys.argv`.
- **Tests:** `Check.equal`, `Check.holds`, and `Check.property` with QCheck.
- **Session:** keeps definitions, the toplevel's directives, files and the channels open on them.
- **Libraries:** [findlib libraries and dune libraries of your own](nix.md#ocaml).
- **Limits:** an `int` has 31 bits (32 in the JavaScript build), so use `Int64` for larger numbers.
- **Download:** 4.6 MB: 2.0 MB for a run, 2.6 MB for the editor. The JavaScript build is 3.7 MB, 1.1 MB of it for
  a run.

<a id="oxcaml"></a>
### OxCaml

`oxcaml`, `ox` · 5.4.0-ox9

As [OCaml](#ocaml), with OxCaml's modes and unboxed types, `Stdlib_stable` and `Stdlib_upstream_compatible`.

- **Editor:** Merlin, as for OCaml, with modes.
- **Outputs:** Output, with the toplevel's answers.
- **Input:** `read_line`, `stdin`; arguments in `Sys.argv`.
- **Tests:** `Check.equal`, `Check.holds`, and `Check.property` with QCheck.
- **Session:** as for OCaml.
- **Libraries:** [opam packages and dune libraries of your own](nix.md#oxcaml).
- **Limits:** an `int` is as wide as in OCaml here. `[@zero_alloc]` is not checked.
- **Download:** 7.4 MB; the JavaScript build is 6.0 MB.

<a id="scheme"></a>
### Scheme

`scheme`, `r7rs`, `chibi` · Chibi-Scheme 0.12

Chibi-Scheme, built to WebAssembly: R7RS-small with its libraries, and miniKanren as
`(faster-minikanren)`. A run shows what the program prints and the values of its forms; an error comes with
its line and the calls that led there.

- **Editor:** read errors and unbound names, without running the program; hover and completion for R7RS;
  definitions at the top level.
- **Outputs:** Output; Expanded, the macro at the cursor.
- **Input:** `read-line`; arguments by `(command-line)`.
- **Tests:** `(test "name" expected expression)` of `(chibi test)`.
- **Libraries:** [R7RS libraries, published ones and your own](nix.md#scheme).
- **Limits:** a program that begins with `import` has only what it imports. One without has all of R7RS.
- **Download:** 0.6 MB.

<a id="sml"></a>
### Standard ML

`sml`, `standard-ml` · SOSML 1.6.11

SOSML, an interpreter in JavaScript. It shows each declaration's bindings as a toplevel prints them.

- **Editor:** SOSML's own check: errors, types on hover, completion of the library and of the program's names,
  and definitions at the top level.
- **Outputs:** Output; Types.
- **Input:** `TextIO.stdIn`: `TextIO.inputLine`, `inputAll`, `input1` and the like.
- **Limits:** an `int` has 31 bits, so 13! raises `Overflow`. Of the Basis library there are `Array`, `Bool`,
  `Char`, `Int`, `List`, `ListPair`, `Math`, `Option`, `Real`, `String`, `StringCvt`, `TextIO` (without
  files), `Vector` and `Word`, each without its rarer functions.
- **Download:** 0.08 MB.

## Array languages, Forth and Logo

<a id="bqn"></a>
### BQN

`bqn` · CBQN 0.12.0

CBQN, built to WebAssembly. A run shows what the program prints, then the value of its last line.

- **Editor:** errors from CBQN's own compiler; hover with the help of BQN's project; formatting, which puts the glyph
  for each `\` and key in a pasted program.
- **Glyphs:** `\` and a key, as BQN's own editors have them: `\r` becomes `↑`. The list after `\` says what each glyph
  does, and Ctrl+Space after a word such as `take` finds it.
- **Outputs:** Output; Explain, a drawing of how each statement is parsed.
- **Input:** `•GetLine`, `•term`; arguments in `•args`.
- **Limits:** no files of the reader's, no processes and no network. Glyphs are drawn in the reader's fonts.
- **Download:** 0.4 MB.

<a id="uiua"></a>
### Uiua

`uiua`, `ua` · 0.19.1

Uiua's own interpreter, built to WebAssembly as its website's is. A run shows what the program prints, then its
stack: arrays are drawn, and an image array is a picture, also by `&ims`.

- **Editor:** Uiua's own compiler and formatter: errors and advice, hover with documentation, completion of a
  glyph by its name, definitions, and formatting, which turns names into glyphs.
- **Outputs:** Output.
- **Input:** `&sc`, `&rs`, `&ru`; arguments by `&args`.
- **Tests:** a line that asserts, `⍤⤙≍ expected got # its name`, in a `test` block or not.
- **Limits:** no animations (`&gifs`, `&ap`), files, sound or network. Glyphs are drawn in the reader's fonts.
- **Download:** 1.6 MB.

<a id="forth"></a>
### Forth

`forth`, `gforth` · Gforth 1.0.2

Gforth, the GNU project's Forth, built to WebAssembly: every word set of the Forth 2012 standard, and Gforth's
own words. A run shows what the program prints, then the stacks it leaves, the top first. An error comes with its
line, its word and the calls that led there. The outputs Diagram and Steps go through the run word by word, also inside
a definition, and show the stacks and the variables after each: Diagram as a drawing, where a stack has places on each
other and an array is a row of boxes, Steps as a list.

- **Editor:** a scan of the text: undefined words and control words that do not match; hover and completion of
  1,200 words, with their stack effects, and of the program's own; definitions.
- **Outputs:** Output; Diagram and Steps, the first thousand.
- **Input:** `KEY`, `ACCEPT`. A program gets no arguments.
- **Limits:** a cell has 32 bits. Steps do not show locals or the return stack. `require` finds `string.fs`,
  `random.fs`, `struct.fs`, `mini-oof2.fs` and `ttester.fs` only. There is no interface to C, and there are no
  threads.
- **Download:** 0.48 MB.

<a id="logo"></a>
### Logo

`logo`, `ucblogo` · jslogo 2026-10-02

jslogo, Joshua Bell's Logo in JavaScript, which follows UCBLogo. A run shows what the program prints, then the
turtle's drawing, which is sharp at any size.

- **Editor:** unknown names, missing inputs and missing brackets, without running the program; hover and
  completion from jslogo's guide; definitions.
- **Outputs:** Output.
- **Input:** `readlist`, `readword`. A program gets no arguments.
- **Limits:** procedures and lists run at most 20,000 deep inside each other. There is no sound, file, mouse or
  animation.
- **Download:** 0.1 MB.

## Web pages and documents

<a id="html"></a>
### HTML

`html`, `htm` · parse5 8.1.1

The browser draws the page as the reader types, in a frame without network and scripts.

- **Editor:** the errors that the HTML standard names; what may stand where, pictures without a text and fields
  without a label; the page's [CSS](#css). Also hover, completion, renaming of both tags of a pair, and
  formatting. These come from parse5, html-validate and VS Code's HTML service.
- **Outputs:** Page; Tree, what the browser made of the text: what it added, moved, closed or ignored.
- **Files:** the page takes stylesheets and SVG pictures.
- **Limits:** scripts do not run, and nothing is loaded from the web.
- **Download:** 0.36 MB.

<a id="css"></a>
### CSS

`css` · vscode-css-languageservice 6.3.10

The browser draws the page that the rules are for, as the reader types.

- **Editor:** VS Code's CSS service, with css-tree for values that a property does not take: errors, with fixes
  for misspelt names, hover, completion (also of the markup's classes and ids), definitions, renaming and
  formatting.
- **Outputs:** Page.
- **Files:** the HTML file beside the rules is the page. Without one it is a small page of the usual
  elements: a heading, a list, a form and a table.
- **Download:** 0.2 MB.

<a id="typst"></a>
### Typst

`typst`, `typ` · 0.15.1

Typst's own compiler, built to WebAssembly.

- **Editor:** Typst's own library for editors: errors and warnings, hover, completion, and definitions of the
  document's names and labels.
- **Outputs:** Document, each page as SVG; Text, where a formula is its letters in a row, or its `alt`; Outline,
  the headings.
- **Files:** `#import "template.typ"`, as in a directory.
- **Limits:** the fonts have the Latin, Greek and Cyrillic scripts; a site can
  [add others](nix.md#fonts-for-typst). Slovak text is not hyphenated. There are no packages of Typst Universe.
- **Download:** 7.5 MB, with fonts for text, code and formulas.

## Diagrams and shaders

<a id="dot"></a>
### Graphviz (DOT)

`dot`, `graphviz`, `gv` · Graphviz 16.1.3

Graphs in the DOT language, drawn by Graphviz itself. The drawing changes as the reader types. A node or
a cluster in it leads to its places in the text, and the one at the cursor is marked. A graph without colours of its own is
drawn in those of the page, light or dark. One that names colours stays as Graphviz draws it, on white.

- **Editor:** errors at their place, and what Graphviz warns of as it draws with the chosen layout: an unknown colour,
  shape, style or arrow, a port that a node does not have, a label that is not correct HTML. Hover and completion of
  attributes and their values, of colours, shapes and nodes; a new name for a node in the whole graph; fixes for `--`
  in a directed graph and `->` in an undirected one, which can also turn one into the other.
- **Outputs:** Drawing, with a choice of the layout: dot, neato, fdp, circo or twopi. A `layout=` in the text wins over
  the choice.
- **Limits:** an attribute with a misspelt name is ignored without a word, as Graphviz does. Images from files are not
  drawn, and links in a graph cannot be followed. Only the first graph of a text is read. A layout has 10 seconds:
  circo may need more for some hundred nodes with many edges.
- **Download:** 0.47 MB.

<a id="d2"></a>
### D2

`d2` · D2 0.12.1

Diagrams in the language D2, drawn by D2 itself: shapes inside of shapes, sequence diagrams, tables of a database,
classes, and shapes that hold Markdown, a formula or code. The drawing changes as the reader types. A shape in it
leads to the places that name it, and the one at the cursor is marked. It has the page's colours, light or dark. A diagram
that names colours or a theme of its own stays as D2 draws it.

- **Editor:** errors and warnings at their place, D2's own formatting, completion of styles, shapes and the other
  words of D2. The places that name the shape at the cursor are marked.
- **Outputs:** Drawing, with a choice of the layout: dagre, ELK or TALA. A `layout-engine` in the text holds until the reader
  chooses another. A text with layers, scenarios or steps has a drawing for each board, under a slider.
- **Files:** `other: @greet` imports `greet.d2`, a file beside the code. An error in it stands at the import.
- **Limits:** icons and images from the web are not loaded, and links in a diagram do nothing, nor does D2's sign for a
  tooltip. The words of a tooltip are part of the shape's description. A layout has 10 seconds: TALA, the slowest,
  takes about 2 for 100 connections.
- **Download:** 4.8 MB, 14 MB unpacked.

<a id="dbml"></a>
### DBML

`dbml` · DBML 13.1.1

The tables of a database in the language DBML, as a diagram and as SQL. DBML's own compiler reads the text and its
exporters write the SQL; Graphviz draws the tables, in the page's colours. The diagram changes as the reader types.
A table in it leads to its definition and to the references that name it, and the cursor in one of these marks the table.
A screen reader hears its notes and those of its columns, and the pointer shows them.
A line leads from a column to the column that it refers to, and its ends say how many rows each side has.

- **Editor:** errors at their place: a table or column that does not exist, two of one name, a setting that DBML does not know.
  Hints where a reference and its columns disagree, or where a row breaks a key, with fixes for some. Completion of
  tables, columns, types and settings; hover shows the table, column or enum that a name stands for; its definition
  and uses.
- **Outputs:** Schema, the diagram. SQL, with a choice of the database: PostgreSQL, MySQL, SQL Server or Oracle.
- **Limits:** DBML has no exporter for SQLite, and no database runs the SQL here. A type is passed on as it stands, so
  `text` is written for Oracle too, which does not have it. Defaults, indexes, checks and enums are in the SQL and
  not in the diagram, and `headercolor` has no effect.
- **Download:** 0.61 MB.

<a id="glsl"></a>
### GLSL

`glsl`, `frag` · ES 3.00, glslang 16.6.0

Fragment shaders: a small program that gives each pixel its colour. The reader's own graphics card draws the picture,
through the browser's WebGL. A shader is written in one of two ways:

- **`mainImage`**, as on Shadertoy, with `iTime`, `iResolution`, `iMouse`, `iFrame` and `iTimeDelta`:

  ```glsl
  void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = fragCoord / iResolution.xy;
    fragColor = vec4(p, 0.5 + 0.5 * sin(iTime), 1.0);
  }
  ```

- **a whole shader** with `main`, in GLSL ES 3.00 or 1.00. It declares its uniforms itself. `u_time`, `u_resolution`
  and `u_mouse` get their values, and so do the names above.

**The picture moves only where the site gives programs a canvas:** `configure({ sandbox: { canvas: "on" } })` on the
page, and a directory built with `--canvas on`. Without it the reader sees the first picture, at 0 seconds. The field
"Time (seconds)" chooses another moment, on a page that shows [an output's fields](#input-files-sessions-and-tests). A
moving picture also follows the pointer, as `iMouse` or `u_mouse`, once the reader has clicked it.

- **Editor:** errors at their line, by glslang, the reference compiler of GLSL. Hover, completion and call hints for GLSL's
  functions and types and for the program's own; definitions.
- **Outputs:** Output, the picture. Translated, the same shader as HLSL, Metal or SPIR-V, by SPIRV-Cross and glslang.
- **Limits:** no textures (`iChannel0`), no second pass, no sound, no vertex shader. A picture that takes too long ends the
  run, because the browser takes the graphics card away. A browser without WebGL for workers shows the errors and the
  translation, and says that it cannot draw. A shader in GLSL ES 1.00 is not translated.
- **Download:** 0.55 MB; 0.41 MB more for HLSL and Metal.

## Shell, queries and configuration

<a id="jq"></a>
### jq

`jq` · 1.8.2

jq's own command, built to WebAssembly. The code is the filter. Results are coloured as on a terminal.

- **Editor:** jq's own compiler: errors; hover and completion of its functions, formats and syntax, and of the
  filter's own functions and variables; definitions.
- **Outputs:** Output.
- **Input:** the JSON that it filters; the arguments are jq's options, such as `-r`, `-s` or `--arg name value`.
  With no input the filter runs on `null`.
- **Download:** 0.3 MB.

<a id="nix"></a>
### Nix

`nix` · 2.36.1

Nix's own evaluator, built to WebAssembly. It shows the value of an expression, with traces, warnings and errors
as Nix prints them. The functions of nixpkgs' `lib` are there as `<nixpkgs/lib>`.

- **Editor:** nil, a language server for Nix: syntax errors, unbound names and unused bindings, hover with the
  documentation of the builtins and of `lib`, completion, definitions, references, rename and code actions.
  nixfmt formats.
- **Outputs:** Value; JSON, the value as that; Derivations, with their store paths and a graph of which
  needs which; Parsed, the expression as Nix reads it.
- **Input:** the argument that `--arg-from-stdin` names. The arguments are the options of
  `nix-instantiate --eval`, such as `--argstr name value`.
- **Files:** `import ./total.nix`; other files as paths.
- **Tests:** what `lib.runTests` takes: a set with `testX = { expr = …; expected = …; }`, in a file that
  imports `./main.nix`.
- **Libraries:** [Nix libraries, published ones and your own](nix.md#nix).
- **Limits:** nothing is built or fetched, there is no Git, and of nixpkgs there is `lib` alone, without the
  packages. An evaluation has 60 seconds and 2 GB of memory.
- **Download:** 2.2 MB.

<a id="shell"></a>
### Shell

`shell`, `bash`, `sh` · Bashkit 0.25.0

Bashkit runs scripts in Bash's language, with the usual text tools: `grep`, `sed`, `awk`, `sort`, `find`,
`xargs`, `jq` and more. It is a reimplementation in Rust, not GNU Bash itself. The files that a script leaves
are shown.

- **Editor:** ShellCheck 0.12.0: its findings and its fixes; hover from each command's own help; completion of
  commands and of the script's functions and variables, and their definitions.
- **Outputs:** Output; ShellCheck, its findings as a list.
- **Input:** `read`; arguments in `$1`, `$@`.
- **Files:** a script finds them in its directory, and can `source` one.
- **Limits:** files are in memory, and there is no network.
- **Download:** 3.4 MB.

<a id="sql"></a>
### SQL

`sql`, `sqlite` · SQLite 3.55.0

SQLite's own WebAssembly build, with FTS5, R-tree and exact 64-bit integers. A run executes the script in a new
database in memory and shows each query's result as a table.

- **Editor:** SQLite's own parser, with each error at the token that SQLite names; hover, completion and
  definitions from the tables that the script creates.
- **Outputs:** Output, in which `EXPLAIN QUERY PLAN` gives a tree; Schema, the tables with their columns, and where
  foreign keys join them a diagram.
- **Libraries:** [databases of your own](nix.md#sql), to give the reader a table to query.
- **Limits:** what the program `sqlite3` adds, such as `.tables` or `generate_series`, is not here.
- **Download:** 0.44 MB.

## Assembly and compiler languages

Each of the assembly languages shows the registers, the flags where the processor has them, and the memory that
the program wrote. Its output Steps runs the program an instruction at a time, for the first thousand, and shows the
registers, the stack and the memory after each, with what it changed. A place on the stack says what it is, such as
`saved rbp` or `return to main+8`, and an array is one row.

The tab Diagram draws the same steps as memory cells. A register is a box, an array or a vector is a row of boxes, and the
stack is places on each other, with the name of the function that each belongs to. Arrows show what points where. To
put the drawing somewhere else on the page, name it: `<paidia-output for="p1" output="steps.diagram">`.

The tests of an exercise [have a form of their own](#tests-of-an-assembly-program).

<a id="arm64"></a>
### ARM assembly (A64)

`arm64`, `aarch64`, `a64`, `asim` · LLVM 23.1.8, ASim 2026-06-10

LLVM's assembler, and ASim, a simulator made for teaching. They have the integer instructions, loads, stores and
branches of A64, a console for text and keys, and Linux's calls `read`, `write` and `exit`.

- **Editor:** LLVM's assembler: errors; hover and completion for instructions, directives, registers and the
  program's names; definitions.
- **Outputs:** Output; Registers; Memory; [Diagram and Steps](#assembly-and-compiler-languages); Machine code, beside
  its lines.
- **Input:** Linux's `read`, for a line; `mrs x0, console`, for a key. A program can also wait for a line from
  the reader. A program gets no arguments.
- **Tests:** a line for each thing that the program leaves, such as `x0 = 9`.
- **Limits:** no floating point, vectors or atomics.
- **Download:** 1.0 MB.

<a id="mips"></a>
### MIPS assembly

`mips`, `mips32`, `mars` · MARS 4.5, 2026-11-10

MARS, a simulator made for teaching: MIPS32 with its pseudo-instructions and floating point, in single and
double precision. `.set noreorder` gives branches their delay slots.

- **Editor:** MARS's own assembler: errors; hover and completion for instructions, directives, registers, system
  calls and the program's names; definitions.
- **Outputs:** Output; Registers; Memory; [Diagram and Steps](#assembly-and-compiler-languages); Machine code, beside
  its lines.
- **Input:** system calls, for a number, a character, a line or bytes. The number of arguments is in `$a0`,
  the address of their list in `$a1`. A program can also wait for a line from the reader.
- **Tests:** a line for each thing that the program leaves, such as `$t0 = 9`.
- **Limits:** no files and no display.
- **Download:** 0.21 MB.

<a id="riscv"></a>
### RISC-V assembly

`riscv`, `rv32`, `rv64`, `rars` · RARS 1.6, 2026-11-10

RARS, a simulator made for teaching: RV32, or RV64 if the program says `.attribute arch, "rv64gc"`, with
multiplication, atomics, floating point and the common bit instructions.

- **Editor:** RARS's own assembler: errors; hover and completion for instructions, directives, registers, system
  calls and the program's names; definitions.
- **Outputs:** Output; Registers; Memory; [Diagram and Steps](#assembly-and-compiler-languages); Machine code, beside
  its lines.
- **Input:** system calls, for a number, a character, a line or bytes. The number of arguments is in `a0`, the
  address of their list in `a1`. A program can also wait for a line from the reader.
- **Tests:** a line for each thing that the program leaves, such as `a0 = 9`.
- **Limits:** no files, no display and no interrupts.
- **Download:** 0.25 MB.

<a id="x86-64"></a>
### x86-64 assembly (NASM)

`x86-64`, `nasm`, `asm`, `amd64`, `x64` · NASM 3.02, Blink 5d4016b

NASM assembles a program for Linux, and the emulator Blink runs it: the instructions up to AVX2, and Linux's
calls for input, output, memory and time, with files in memory. A fault comes with its line and its reason.

- **Editor:** NASM itself: errors; hover and completion of 945 instructions, the directives, the registers and
  the program's names; definitions.
- **Outputs:** Output; Registers; Memory; [Diagram and Steps](#assembly-and-compiler-languages); Machine code, beside
  its lines.
- **Input:** the system call `read`. The arguments are on the stack, the first at `[rsp + 16]`. A program can
  also wait for a line from the reader.
- **Tests:** a line for each thing that the program leaves, such as `rax = 9`.
- **Limits:** no MMX, AES or SHA instructions, no threads, no other process and no network.
- **Download:** 0.62 MB.

<a id="x86-64-gas"></a>
### x86-64 assembly (GNU syntax)

`x86-64-gas`, `gas`, `att` · LLVM 23.1.8, Blink 5d4016b

As [with NASM](#x86-64), but in the syntax that gcc and clang write, and assembled by LLVM. The operands are in
AT&T's order or, after `.intel_syntax noprefix`, in Intel's. A text with `main` in place of `_start` runs too.

- **Editor:** as with NASM, with the errors of LLVM's assembler.
- **Outputs:** Output; Registers; Memory; [Diagram and Steps](#assembly-and-compiler-languages); Machine code, beside
  its lines.
- **Input:** as with NASM. A program can also wait for a line from the reader.
- **Tests:** as with NASM.
- **Limits:** as with NASM.
- **Download:** 1.1 MB.

<a id="llvm-ir"></a>
### LLVM IR

`llvm-ir`, `llvm` · 23.1.8

The intermediate language that clang, rustc and others compile to. A run compiles the text to WebAssembly with a C
library. LLVM's own interpreter runs the same program step by step, and stops at most undefined behaviour.

- **Editor:** LLVM's own reader, verifier and lint: errors and warnings with quick fixes; hover from LLVM's
  language reference; completion, definitions and references.
- **Outputs:** Output; Interpreter, its steps as a table; [Diagram and Steps](#assembly-and-compiler-languages), the same
  with the values of each call and what lies in memory; Passes, the text after passes of the reader's choice (`opt`);
  Optimized, after a whole optimization; Control flow, that of each function; WebAssembly.
- **Input:** `@getchar`, and in a compiled run also `@scanf` and the others of C; arguments in the `argv` of
  `@main`. A compiled run can also wait for a line from the reader, with [JSPI](#browsers-and-phones). The
  interpreter cannot.
- **Tests:** a line for each variable that the program leaves, such as `@total = 9`.
- **Limits:** a text with pointers of 64 bits runs from Chrome 133, Firefox 134 and Safari 27.3 on. The interpreter
  has 17 functions of the C library, such as `printf` and `malloc`, but not `scanf`.
- **Download:** 14.8 MB, 0.9 MB of it for the editor, and 0.5 MB more for a text with pointers of 64 bits.

<a id="wat"></a>
### WebAssembly

`wat`, `wasm`, `webassembly` · 3.0

The browser's own engine runs a module written in the text format. A run shows what it prints, then what its
functions return, as a table. A trap comes with its instruction. A module can import `"console" "log"`, which
prints its arguments, and `"console" "write"`, which prints text from the exported memory by its offset and
length.

- **Editor:** wasm-tools: syntax and type errors; hover and completion of every instruction, from the standard's
  index, and of the module's names; definitions.
- **Outputs:** Output; Binary, byte by byte, linked to the text.
- **Input:** no standard input. The arguments are a call of an exported function, such as `fib 10`. Without them
  a run calls `main`, else `_start`, else every exported function that takes no arguments.
- **Download:** 0.32 MB.

### Tests of an assembly program

The assembly languages and LLVM IR share a form for the tests of an exercise. The program runs once, without
input, and each line is a test of what it leaves:

```text
a0 = 9                      # the ninth: a comment behind a line is the test's name
a1 = 0xff                   # also 0b1010, 'c' and -3
fa0 = 0.33                  # a number with a point is compared to the places it has
$f2:8 = 0.25                # a double in MIPS, which fills two registers: 8 bytes
table = 3, 1, 4             # the numbers from a label on, which fill the room up to the next label
bytes:1 = 1, 2, 3           # each of 1 byte (or 2, 4, 8), where they do not fill that room
greeting = "Hello"          # the text at a label, up to its byte 0
output = "9\n"              # all that the program printed; blank space at its end does not count
exit = 0                    # its exit status
```

A register has any of its names. One of whole numbers takes no number with a point. In LLVM IR a line names a
variable, `@total = 9`.

## Logic programming and solvers

<a id="clingo"></a>
### Clingo

`clingo`, `asp`, `gringo`, `clasp` · 5.8.3

clingo, for answer set programming, built to WebAssembly.

- **Editor:** clingo reads the program: its own syntax errors and unsafe variables; hover, completion and
  definitions of the program's predicates and of clingo's directives.
- **Outputs:** Output, the command's text; Answer sets, each as a table; Graph, each answer set drawn; Optimization, the way
  to an optimum; Statistics; Ground program.
- **Graph:** the atoms that [clingraph](https://clingraph.readthedocs.io) draws, as far as the program shows them (`#show`):
  `node(X)`, `edge((X,Y))`, and `attr(node,X,NAME,VALUE)` or `attr(edge,(X,Y),NAME,VALUE)` for how one looks; also a plain
  `edge(X,Y)`. The attribute `label` is the text, a colour is written behind it as a word, and `style` (`bold`, `filled`) and
  `penwidth` make a node or an edge stand out. `attr(graph_edges,default,dir,forward)` gives all edges arrows. Other
  attributes are ignored.
- **Input:** a second file of facts and rules; the arguments are clingo's options, such as `--opt-mode=optN`.
- **Parameters:** `models`, how many answer sets (0 for all); `seconds`, the most that a run may take.
- **Limits:** one thread, 1 GB of memory, and 60 seconds unless `seconds` or `--time-limit` says otherwise. A search that
  reaches its limit shows the best found. `#script` takes Lua, not Python, and `#include` finds only
  `<incmode>`.
- **Download:** 0.7 MB.

<a id="egglog"></a>
### egglog

`egglog`, `egg` · 3.0.0

egglog with the experimental extensions of its project, built to WebAssembly. A run shows each command's answer
and a verdict for each `check` and `fail`.

- **Editor:** egglog's own parser and type checker: errors and warnings; hover with types and documentation,
  completion and definitions.
- **Outputs:** Output; E-graph, drawn.
- **Download:** 0.7 MB.

<a id="elpi"></a>
### Elpi

`elpi` · 4.1.4

Elpi, a λProlog with constraints. A run answers `main`, then every query that is written as a comment,
`% ?- goal.`, in a table with the constraints that are left.

- **Editor:** elpi-lsp, Elpi's own language server: syntax, type and determinacy errors, types on hover,
  definitions, and completion of the builtins and the program's names. A program that accumulates a file of the
  page is checked in full only on Run.
- **Outputs:** Output.
- **Input:** `std_in`; arguments in the list of strings that `main` takes.
- **Files:** `accumulate family.` for `family.elpi`; `open_in "title.txt" S` for any file.
- **Limits:** a program writes no files and runs no command.
- **Download:** 0.53 MB.

<a id="minizinc"></a>
### MiniZinc

`minizinc`, `mzn` · 2.11.1

MiniZinc with the solvers Gecode, Chuffed, HiGHS and Cbc, built to WebAssembly.

- **Editor:** MiniZinc reads the model: its own syntax and type errors; hover from the standard library's
  documentation, completion and definitions.
- **Outputs:** Output, the command's text; Solution, each as a table; Drawing, what the model draws; Optimization,
  the way to an optimum; Statistics; Flat model.
- **Drawing:** a model draws with the functions of MiniZinc's own `ide/vis.mzn`: `output vis_gantt(start, duration);`
  gives a schedule, `vis_geost_2d` shapes in a plane, `vis_bar` and `vis_column` bars, `vis_graph` and
  `vis_digraph` a graph. Lines and points (`vis_line`, `vis_scatter`) are shown as tables. A page of your own
  (`vis_server`) opens only in MiniZinc's IDE.
- **Input:** the model's data, in MiniZinc's notation or as JSON; the arguments are MiniZinc's options, such as
  `--solver chuffed`.
- **Parameters:** `all`, whether it looks for every solution; `seconds`, the most that a run may take.
- **Limits:** one thread, 2 GB of memory, and 60 seconds unless `seconds` or `--time-limit` says otherwise. A search that
  reaches its limit shows the best found.
- **Download:** 4 MB.

<a id="prolog"></a>
### Prolog

`prolog`, `swipl` · SWI-Prolog 11.0.4

SWI-Prolog, built to WebAssembly, with clpfd, CHR, tabling, `library(pcre)` and `library(unicode)`. A run answers
every query that is written `?- Goal.`, as a table.

- **Editor:** the same system loads the program: syntax errors, variables used once, unknown procedures; hover,
  completion and definitions.
- **Outputs:** Output; Proof, a proof tree.
- **Trees:** with `:- use_rendering(svgtree).` in the program, as in SWISH, Output draws each answer's terms as trees, such as
  the parse trees of a grammar. `:- use_rendering(svgtree, [list(false)]).` leaves lists as they are. SWISH's other
  renderers draw nothing here, and the answers stay text.
- **Input:** `read/1`; arguments in the flag `argv`.
- **Tests:** plunit: `test(Name, Answer == Expected) :- …` between `begin_tests` and `end_tests`.
- **Libraries:** [packs and modules of your own](nix.md#prolog).
- **Download:** 2.3 MB.

<a id="smtlib"></a>
### SMT-LIB

`smtlib`, `smt`, `smt2`, `z3` · Z3 5.5.0

The solver Z3, built to WebAssembly. A run shows each answer at its command.

- **Editor:** Z3 reads the script and solves nothing: its own syntax and sort errors, each declared name with its
  sort on hover, completion of commands, options and names, and definitions.
- **Outputs:** Answers; Model, as a table; Unsat core, with what it asserts; Proof.
- **Limits:** one thread. A `check-sat` that takes 20 seconds answers `unknown`, with the reason. There is no
  `include`.
- **Download:** 3.8 MB.

## Proof assistants

<a id="abella"></a>
### Abella

`abella`, `thm` · 2.1.0.2

Abella, a proof assistant for languages with binders. The reader steps through a proof: a command on or back, or to
the cursor.

- **Editor:** Abella itself: the command that fails, hover, and completion of names, commands and tactics.
- **Outputs:** Goals, where the proof stands or at the cursor; Output, the answers of `Query` and what `Show`
  prints; Theorems, as a table.
- **Files:** `Specification "paths".` takes `paths.sig` and `paths.mod`. The specifications of Abella's own
  examples are there by name.
- **Download:** 0.19 MB.

<a id="agda"></a>
### Agda

`agda` · 2.9.0

Agda, built to WebAssembly, with part of its standard library, version 2.4.1. Check checks the module.
Where the browser has [JSPI](#browsers-and-phones), Agda stays loaded between checks, so a mistake is marked in under a second.
Elsewhere each check starts Agda anew, which takes some seconds.

- **Editor:** Agda itself: errors, types, completion, the colours of names, references, and definitions, also in the
  standard library. The symbols are typed by name, as in Agda's extension for VS Code: `\to` gives `→`, and a `\`
  shows them all.
- **Outputs:** Check; Goals, a hole's goal and context after a check, each name with its type and where it is
  bound; Normal form, of an expression.
- **Libraries:** [other modules of the standard library, or none](nix.md#agda).
- **Limits:** no stepping, because Agda checks a module whole.
- **Download:** 6.5 MB, and 16.2 MB more for a text that imports the standard library.

<a id="lean"></a>
### Lean 4

`lean`, `lean4` · 4.37.1

Lean's own server, with Lean's libraries `Init`, `Std` and `Lean`. **It runs on a server that your site operates**,
because every build of it for browsers needs threads. See [nix.md](nix.md#lean-and-rocq-on-a-server-of-yours).

- **Editor:** everything that Lean's server offers, errors, hover and completion among them. The symbols are typed by
  name, as in Lean's extension for VS Code: `\to` gives `→`, and a `\` shows them all.
- **Outputs:** Goals, those at the cursor, each subexpression with its type and docstring; Output, the messages
  of the text, and what `main` prints, which runs in a process of its own.
- **Input:** `IO.getStdin`; arguments in the `List String` of `main`.
- **Tests:** `theorem name : statement := sorry`. The reader's theorem of that name must be proved, without
  `sorry` or an axiom that the page does not allow. A definition that the tests repeat must be written as the
  reader's is; one that only computes to the same does not do.
- **Libraries:** [Lean packages and modules of your own](nix.md#lean).
- **Limits:** no Mathlib, unless your site adds it.
- **Download:** none for the engine. It takes 3.6 GiB on your server.

<a id="rocq"></a>
### Rocq

`rocq`, `coq`, `v` · 9.1.0, coq-lsp 0.2.4

Rocq, formerly Coq, with its Standard Library, in the WebAssembly build of coq-lsp. The reader steps through a proof:
a sentence on or back, or to the cursor. The lines that are still being checked are marked.

- **Editor:** coq-lsp: errors, hover and completion.
- **Outputs:** Goals, where the proof stands or at the cursor, each name with its detail; Output, the messages of
  `Compute`, `Check` and `Print`.
- **Tests:** `Theorem name : statement. Admitted.` The reader's theorem of that name must be proved, without
  `Admitted` or an axiom that the page does not allow. Its statement must compute to the page's.
- **Libraries:** [libraries without an OCaml plugin, and theories of your own](nix.md#rocq).
- **Limits:** `Timeout` sets no limit. There is no MathComp: take [the next entry](#rocq-server) for that.
- **Download:** 10.2 MB, and 17 MB more at the first `Require`.

<a id="rocq-server"></a>
### Rocq with MathComp

`rocq-server`, `mathcomp` · 9.3.1

The newest Rocq with the Standard Library and the Mathematical Components library 2.6.0. **It runs on a server that
your site operates.** See [nix.md](nix.md#lean-and-rocq-on-a-server-of-yours).

- **Editor:** rocq-lsp, with what the browser's [Rocq](#rocq) has.
- **Outputs:** Goals; Output. Both are as in the browser's Rocq, and so is stepping.
- **Tests:** as for the browser's Rocq.
- **Libraries:** [libraries, those with OCaml plugins too, and theories of your own](nix.md#rocq).
- **Download:** none for the engine. It takes 0.8 GiB on your server.

<a id="rzk"></a>
### Rzk

`rzk` · 0.11.6

Rzk, a proof assistant for synthetic ∞-categories, built to WebAssembly. Check checks the file and answers each
`#compute`.

- **Editor:** Rzk's own language server: errors and holes, hover with types, completion, definitions, references
  and formatting. The symbols are typed by name, as in Rzk's playground: `\to` gives `→`, and a `\` shows them all.
- **Outputs:** Check; Goals, a hole's goal and context; Diagrams, of what maps from a cube.
- **Download:** 1.9 MB.

<a id="twelf"></a>
### Twelf

`twelf`, `elf` · 1.7.1+

Twelf, an implementation of the logical framework LF, with the changes made since version 1.7.1 (commit
`4224d07`).

- **Editor:** Twelf's own check, without its searches: errors, hover with types, completion and definitions.
- **Outputs:** Check, the declarations with the types that Twelf reconstructed; Answers, those of the queries;
  Theorems, what it proved: modes, worlds, termination, coverage and totality.
- **Download:** 0.8 MB.

## Logic and λ-calculus

Five packages of one project, [deduxit](https://github.com/deduxit), each for a family of logics. A line in the code
chooses another member of the family, such as `% fragment: minimal`.

<a id="logic"></a>
### Logic

`logic`, `fol` · deduxit 0.9.0

Classical, intuitionistic and minimal logic, propositional and first-order, with equality.

- **Editor:** parse errors; hover and completion for connectives and fragments.
- **Outputs:** Verdict; Proof, a tree; Countermodel; Step by step, where the reader builds the proof; Truth table;
  Tableau; Drawing; Export.
- **Download:** 2.1 MB.

<a id="linear-logic"></a>
### Linear logic

`linear-logic`, `ll` · deduxit 0.9.0

Classical, intuitionistic and affine linear logic, Mix, cyclic linear logic and the Lambek calculus,
propositional and first-order.

- **Editor:** parse errors; hover and completion for connectives and fragments.
- **Outputs:** Verdict; Proof, a tree; Step by step; Proof net; λ-term; Drawing; Export.
- **Download:** 2.1 MB.

<a id="modal-logic"></a>
### Modal logic

`modal-logic`, `modal` · deduxit 0.9.0

The systems K to S5.

- **Editor:** parse errors; hover and completion for connectives and fragments.
- **Outputs:** Verdict; Proof, a derivation in a labelled calculus; Countermodel, a Kripke model; Drawing; Export.
- **Download:** 2.1 MB.

<a id="lambda"></a>
### λ-calculus

`lambda`, `lambda-calculus` · deduxit 0.9.0

Untyped, simply typed and System F terms.

- **Editor:** parse and type errors.
- **Outputs:** Result, the type and the normal form, or the terms of a type; Countermodel; Reduction, step by
  step; Typing, the derivation; Drawing; Export.
- **Download:** 2.1 MB.

<a id="calculus"></a>
### Calculi

`calculus`, `nd` · deduxit 0.9.0

Calculi that are given as files of rules: natural deduction, LK, LJ, LM and LL.

- **Editor:** parse errors.
- **Outputs:** Verdict; Proof, a tree; Step by step; Drawing; Fitch proof; Export.
- **Download:** 2.1 MB.

## Games

<a id="chess"></a>
### Chess

`chess`, `pgn`, `fen` · chess.js 1.4.0

A game in PGN, the usual notation for chess games, or a position in FEN, drawn as a board. The board shows the position
at the reader's cursor, with the last move, a captured piece and a check marked. Variations and comments are read, and
so are the squares and arrows that a comment marks as Lichess writes them (`[%csl Rf7][%cal Gc4f7]`).

- **Editor:** a move that is not legal, with the reason; a move number or a result that does not fit; hover, which says a
  move or a sign such as `?!` in words; completion of the legal moves; a fix for a missing `+`, for `0-0` in place of
  `O-O` and for a wrong number. Move numbers may be left out, and are then shown in grey.
- **Outputs:** Position, the board at the cursor or at the end of the game; Game, one step for each move, then the
  variations; Moves, a table with each move in words.
- **Limits:** the rules of standard chess only, without Chess960. There is no engine, so nothing says which move is best.
  After an illegal move the rest of its line is not read. Game takes at least 330 half-moves, and Moves lists 1,000.
- **Download:** 0.06 MB.

<a id="go-game"></a>
### Go (board game)

`go-game`, `sgf`, `baduk`, `weiqi`, `goban` · SGF 4, @sabaki/go-board 1.5.0

The board game, not the [programming language](#go). The code is a game in SGF, the format of game records, or a
diagram as people type it on Sensei's Library, whose lines begin with `$$`. The rules come from Sabaki, an editor
for Go games.

- **Editor:** a move that the rules forbid (an occupied point, a ko, a point off the board) is underlined with the
  reason, and so are suicide and two moves of one player in a row, as a doubt; brackets that do not match, and rows
  of a diagram that are too long or too short. Hover says what a property means and which move it is, `B[pd]` as
  "Black 1 at Q16"; completion of properties.
- **Outputs:** Position, the board at the cursor, with the text's marks, labels and arrows; Game, move by move;
  Moves, a table.
- **Limits:** a repetition longer than a ko is not found, no score is counted, and nothing plays against the reader.
  Game has at most 1,000 positions, and Moves lists 1,000.
- **Download:** 0.05 MB.

## Music, stories and prose

<a id="alphatex"></a>
### AlphaTex

`alphatex`, `alphatab` · alphaTab 1.10.0

Sheet music and guitar tab as a text, with alphaTab, which draws the score and plays it. A note is a fret on a string
(`3.1.4`) or a letter and an octave (`C4.4`), with its length after the last dot. A page plays the sound when the reader
presses Play, and marks each note in the score and in the text while it is heard. A press on a note in the score leads to
its place in the text.

- **Editor:** alphaTab's own language server: errors and warnings, hover on commands such as `\tempo`, completion of
  commands, their values and the effects of a note, and the arguments of the command that is being typed.
- **Outputs:** Sound, a player; its wave (`sound.wave`), with a row for each instrument; and Score, the sheet music,
  which is drawn again as the reader types. The three are one tab, Score and sound. Files, the piece as MIDI and for
  Guitar Pro. A page that shows [the fields](#input) has one for the speed and one for a metronome.
- **Tests:** the tests are a score too. Each of its bars is a verdict: whether the reader's has the same notes at the
  same time.
- **Limits:** a text with a mistake is neither drawn nor played. A sound has one channel, and ends after seven minutes.
  Tracks for drums share a row of the wave. A piece has one wave for all if it has more than 16 instruments, or if these
  would last longer than ten minutes one after the other. A page that is [built
  ahead](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md#a-notebook-with-its-results-in-the-page)
  holds its sound, 60 kB for each second. The instruments are a small set for phones, so a real guitar sounds better.
  alphaTab puts its logo at the first line of a longer piece, and [asks that it
  stays](https://alphatab.net/docs/attribution).
- **Download:** 0.76 MB, 0.3 MB of it the instruments, which come with the first sound.

<a id="ink"></a>
### Ink

`ink`, `inkle` · inkjs 2.4.1

A branching story in ink, inkle's language for them. The reader plays it in the result: each open choice is a button, and
the story goes on below.

- **Editor:** errors, warnings and TODO notes; hover, which shows where an arrow leads or how a variable is declared;
  completion of the knots after an arrow, and of variables and functions; definitions. Long lines wrap.
- **Outputs:** Story, the text so far with the choices, a step back, a new start and the values of the variables; Map, a
  graph of the knots, with an arrow from each to those that it leads to.
- **Files:** `INCLUDE cave.ink`.
- **Limits:** the buttons work on a story as it was run, so after an edit the reader runs it again. The first play has the
  same chance at every run, and Start again draws anew. Tags are shown as text. A function that a game would give
  (`EXTERNAL`) works only with a fallback written in ink. A story ends with a message after 500 lines without a choice.
- **Download:** 0.09 MB.

<a id="english"></a>
### English prose

`english`, `harper`, `prose` · Harper 3.4.0

A text in English, plain or in Markdown, checked by Harper: spelling, grammar, punctuation, capital letters, repeated
words, and some matters of style. Long lines wrap.

- **Editor:** a mark under each finding, its suggestions as quick fixes, one fix that takes the first suggestion everywhere,
  and hover, which says what the rule is for.
- **Outputs:** Corrections, a table with what to write instead and why; Corrected, the text with the first suggestion for each
  finding. Corrections has the option Dialect (American, British, Australian, Canadian or Indian English), which
  shows with `inputs`. The marks in the editor follow the choice at once.
- **Tests:** the text as you would have it. The reader passes when Harper finds nothing more in theirs and at least three
  quarters of your words are still there, in any order. What Harper finds in your own text does not count.
- **Limits:** Harper finds many mistakes, not all, so an empty table does not make a text right. It judges each word without knowing its
  part of speech in the sentence, and so often misses "its" for "it's" and "there" for "their". A name that it does not know
  is marked as a spelling mistake.
- **Download:** 1.7 MB.

## Science and formulas

<a id="latex-math"></a>
### Formulas (LaTeX)

`latex-math`, `tex-math` · Temml 0.14.1, Speech Rule Engine 5.0.0-rc.5

Formulas as LaTeX's mathematics writes them: drawn, said in words as a screen reader says them, and in Braille. Temml
turns LaTeX into MathML, which the browser draws, and Speech Rule Engine, which MathJax uses too, reads that. A
blank line ends a formula, and a comment above it is its name. Dollar signs or `\[ \]` around it may stay. A paragraph
of `\newcommand` alone holds for the formulas below it.

- **Editor:** what is wrong in a formula, at its place and in plain words; hover, which says how a command is read,
  in the language that the reader chose for In words; completion of commands and environments.
- **Outputs:** Overview, all three together: Formula, the drawing, whose text for screen readers is its reading in the
  page's language; In words, that reading as text; Braille (Nemeth), the code for mathematics that is used in North
  America. With `inputs="options"` the reader chooses the language of In words (Afrikaans, Catalan, Danish, English,
  French, German, Hindi, Italian, Korean, Norwegian in both forms, Spanish or Swedish; other pages hear English) and its
  rules: ClearSpeak, as a teacher would say it, or MathSpeak, which says where each part begins and ends, in three
  lengths.
- **Tests:** a text of the same kind. Each formula in it has to be in the reader's text, and two formulas are the same when
  they are read the same and have the same signs. So `{x \over 2}` passes for `\frac{x}{2}`, but `x/2` does not.
- **Limits:** formulas alone, with none of LaTeX's documents, packages or pictures, but with `\ce` and `\pu` of mhchem for
  chemistry and units. The page draws a formula in its own colour and size, without boxes, lines through a part or lines in a
  table, and a note says so at each such command. Where the browser finds no font for mathematics, large signs and
  brackets stay small. Speech Rule Engine knows no chemistry and reads H₂O as a formula of mathematics. It has no Nemeth
  for some signs, ∏ and ¬ among them, and Braille names them then instead of the formula.
- **Download:** 0.28 MB, and 0.03 MB for each further language that a formula is read in.

<a id="smiles"></a>
### Molecules (SMILES)

`smiles` · RDKit 2026.9.3

Molecules written in SMILES, letters for atoms in a row, drawn as structural formulas. Each line is a molecule, its
SMILES and then its name, as in a `.smi` file; a line that starts with `#` is a comment. RDKit, a library that chemists
use, reads, draws and computes.

- **Editor:** what is wrong with a SMILES, at its place and in words for who is new to it, with a fix where a bracket, a
  capital or a hydrogen is missing; hover, which says what an atom is; completion of common groups after `# find:`.
- **Outputs:** Structure, a drawing of each molecule. Its atoms lead to their places in the text, and the one at the
  cursor is marked and told in words. A line
  `# find: [CX4][OX2H] alcohol` marks a group in the molecules below it; the group is written in SMARTS. Properties, a
  table with the molecules side by side.
- **Numbers:** RDKit computes them from the structure, and none is measured. The molar mass has the natural mix of
  isotopes, the exact mass the commonest isotope of each element. logP says how much rather a molecule dissolves in
  octanol than in water, on a logarithmic scale, and is an estimate by Crippen's method. The polar surface is the sum
  that is called TPSA. Tools count hydrogen bonds and rotatable bonds by rules that differ a little.
- **Tests:** a text of the same kind. A molecule in it has to be in the reader's text, however either writes it. The lines
  `# has: <SMARTS> <name>`, `# lacks: <SMARTS> <name>` and `# formula: C2H6O <name>` ask something of each molecule.
- **Limits:** no reactions, no shapes in three dimensions, and no look-up: a name is only what the text says. The first
  50 molecules are shown, and one may have up to 500 atoms, without the hydrogens that the text leaves out. The formula has carbon first, then hydrogen, then the other elements by the alphabet, so
  hydrogen cyanide is CHN.
- **Download:** 1.8 MB.

<a id="openqasm"></a>
### OpenQASM

`openqasm`, `qasm` · Quantum Development Kit 1.35.0

Quantum circuits as text, in OpenQASM 3 or 2, compiled and simulated by Microsoft's Quantum Development Kit. A run shows
how often each result came in 100 runs. The random numbers start at the same place each time, so a page shows the same
results until the reader asks for new ones.

- **Editor:** the kit's own compiler and language service: errors and advice, hover, completion, definitions, references,
  rename, formatting.
- **Outputs:** Output; Circuit, drawn by Microsoft's own code, where a press on a gate leads to its statement, and with
  a table of the gates where the reader chose closed boxes; Steps, the first 500 statements, each with the quantum state
  and the variables after it and what of them it changed. A state is shown as the amplitudes and the chances of its basis
  states, the 16 most likely.
- **Parameters:** `shots`, how many runs, up to 10,000; `noise`, how likely a gate goes wrong, in percent; `seed`, a number
  that the random numbers follow from, or 0 for new ones each time. A script sets them with
  [`args`](https://github.com/paidia-dev/paidia/blob/main/docs/model.md#run-stop-and-end), and the attribute
  [`inputs`](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md#input) gives the reader a field for each.
- **Tests:** a program that makes the right state, which the reader's must match up to a global phase. The states before
  the first measurement are compared, so other gates that do the same pass. Its first line, a comment, names the test.
- **Limits:** a simulator: no quantum computer runs the program. 100 runs of 16 qubits that are all entangled take some 5
  seconds. Of more qubits fewer runs fit into the time, and the output says how many; 22 are about the most. A state of
  many qubits that is mostly zero, such as a Bell pair's, is fast. A program with an `input` does not run. There are no
  pulses (`defcal`) and no `delay`. Steps end where a state has more than 4,096 amplitudes, and after 12 seconds.
- **Download:** 1.8 MB.

<a id="python-manim"></a>
### Python with Manim

`python-manim`, `manim`, `manimgx` · ManimGX 0.1.1, Python 3.14.2, Pyodide 314.0.8, ty (Ruff 0.17.8)

Animations that explain mathematics, as [Manim](https://www.manim.community) makes them: a program describes a scene,
and Run plays it. The package is [Python](#python) with [ManimGX](https://manimgx.academa.ai), which has the names of
Manim's Community Edition and an engine of its own in Rust. It needs no LaTeX for formulas, and it has light, materials and
shadows for scenes in space. `from manim import *` and `import manimgx as m` are the same here.

**Your site must let it draw.** A package draws only on a site that says so
([Paidia's `renderers`](https://github.com/paidia-dev/paidia/blob/main/docs/sandbox.md#renderers), with what that
opens). Otherwise a sentence stands in place of each animation, with the scene's name and length.
Name the package when you build the directory:

```bash
npx paidia site public/paidia --base /paidia/ --renderers python-manim node_modules/@paidia/lang-python-manim
```

With Nix that is `paidia.sandbox.renderers = [ "python-manim" ];`. Then load `element/sandbox.js` in place of
`element/define.js`, on every page. It makes the same setting as this call, for a site that bundles its scripts:

```js
configure({ sandbox: { renderers: ["python-manim"] } });
```

- **Editor:** as for Python. ty knows the types of ManimGX: a wrong name or argument is an error, and hover shows what a
  function takes.
- **Outputs:** Output, Diagram, Steps, Bytecode and Syntax tree, as for Python. The output has each scene that the program
  defines, a class of `Scene` with a method `construct`, in the program's order. Steps goes through each `construct`.
- **The animation** plays once after a run. A button, a press on the picture or the space bar stops it and starts it, and a
  slider and the arrow keys move it. For a reader who asks for less motion it stands still on its last picture. A
  subcaption stands below the picture. A screen reader hears the name of the scene, its length and the first paragraph of
  its docstring.
- **Input:** as for Python.
- **Files:** as for Python. `SVGMobject("star.svg")` takes a drawing that stands beside the code.
- **Tests:** as for Python.
- **Session:** as for Python. A cell shows the scenes that it defines.
- **Limits:** it is drawn by WebGPU, which Chrome and Edge have from version 113, Safari from 26, and Firefox on Windows and
  newer Macs from 145, if they support the graphics card. Elsewhere a sentence says so. A scene ends after 3 minutes,
  after 14 seconds of computing, or once it is larger than 11 MB, and the output says that it was cut. `Graph`, `DiGraph`
  and the shapes that are made of others, such as `Union` and `Difference`, are not there. No video file is written.
- **Download:** 31.3 MB, 6.2 MB of it for the editor.

<a id="qsharp"></a>
### Q#

`qsharp`, `qs` · Quantum Development Kit 1.35.0

Microsoft's language for quantum programs, with the compiler, the library and the simulator of its Quantum Development
Kit. A run shows what the program prints, a state that it dumps, and how often each result came in 100 runs, with the same
random numbers each time.

- **Editor:** the kit's own language service: errors and advice, hover, completion with the import that a name needs,
  signature help, definitions also in the library, references, rename, formatting, and fixes.
- **Outputs:** Output, Circuit and Steps, as those of [OpenQASM](#openqasm), with the same parameters.
- **Tests:** operations with `@Test()`, as Q#'s own test runner has them; a test fails when it ends with an error, for
  example by `Fact(got == 3, "three is right")`.
- **Limits:** a simulator, as for OpenQASM. One file, without other packages than the standard library. No resource
  estimates.
- **Download:** 1.8 MB.

## Data, rules and messages

<a id="beancount"></a>
### Beancount

`beancount`, `bean` · rustledger 0.25.0

Accounting in plain text. Each entry of the ledger says what one account gives and another takes, and rustledger, an
implementation of Beancount in Rust, holds that they cancel out.

- **Editor:** an entry that does not balance, an account that was never opened, a balance that the ledger does not
  reach; hover; completion of accounts, currencies, payees and, in a query, of BQL; definitions and references of accounts
  and currencies. rustledger formats.
- **Outputs:** Balances, each account under the one that it belongs to, with a column for each currency; Expenses, what
  was spent as bars, the largest first, a picture for each currency; Journal, the entries of the account in the cursor's
  line with the balance after each, or all entries; Query, the answers to the ledger's own `query` lines. Pointing at a bar
  marks the entries that it adds up.
- **A query of the page's own** is the parameter `query` of the output Query. A script sets it with
  [`args`](https://github.com/paidia-dev/paidia/blob/main/docs/model.md#run-stop-and-end), and the attribute
  [`inputs`](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md#input) gives the reader a field for it.
- **Limits:** one file, without `include`. The plugins that rustledger has run, those written in Python do not. Nothing is
  imported from a bank, and no price is fetched. If an entry cannot be read, the outputs show its error alone.
- **Download:** 1.6 MB.

<a id="catala"></a>
### Catala

`catala` · 1.3.2

A language for laws, benefits and taxes: the text of a law, and under each article the program that says the same. An
exception stands in an article of its own, as in a law, and Catala puts the articles together. A run computes the cases
at the end of the text, which are the scopes marked `#[test]`.

- **Editor:** Catala's own language server: errors, which lead to the other places that a mistake has, such as where a
  type comes from; hover with the type; completion; definitions, also in the standard library; references and rename.
  Long lines wrap.
- **Outputs:** Result, what each case gives; Why, a tree that names the article behind each value, and the articles that
  do not apply. Pointing at a part of it marks its place in the law. Two articles that contradict each other are an
  error of the run, and Why names both.
- **Limits:** the English keywords only, not the French or Polish ones. The law is one file: no `Include`, and no module
  of your own beside the standard library. There is no formatter, and no compiling to other languages. The outputs come
  once the law has a scope marked `#[test]`.
- **Download:** 1.1 MB.

<a id="cedar"></a>
### Cedar

`cedar` · 4.16.0

[Cedar](https://www.cedarpolicy.com/) is a language for rules on who may do what. Each policy permits or forbids, and
Cedar decides a request by all of them: one that forbids wins, and without one that permits the answer is no. A page
without files has a small site for photos to write policies for, with three users, two photos and a schema.

- **Editor:** Cedar's own language server: errors in the policies and what the schema finds in them, such as an
  attribute that no photo has, with quick fixes; hover; completion by the schema; formatting.
- **Outputs:** Decisions, a table of the requests, each allowed or denied, with the policies that decided; Policies,
  the users, actions and things that each policy can be about by the schema; Entities, the users and things as a
  drawing, then the schema. A row leads to its policy in the text. All three follow the reader's typing.
- **Files:** `schema.cedarschema`, `entities.json` and `requests.json`, as Cedar's command line reads them.
  `requests.json` has one request or a list of them. A page with a schema or entities of its own has nothing of the
  photo site.
- **Tests:** a list in JSON, as for `cedar run-tests`: each has a `name`, a `request` and the `decision`, `allow` or
  `deny`. It can also have `entities`, and in `reason` the `@id` of policies that must have decided.
- **Limits:** no templates, which are policies with a `?principal` to fill in. The schema is in Cedar's own form, not
  in JSON.
- **Download:** 1.1 MB.

<a id="github-actions"></a>
### GitHub Actions

`github-actions`, `actions` · GitHub's language server 0.3.62

A workflow of GitHub Actions, checked and explained by GitHub's own tools. Nothing of it runs: no job starts, and GitHub
is not asked. A text is read as a workflow, not as the `action.yml` of an action.

- **Editor:** GitHub's language server for workflows: a key or a value that does not fit, a job that needs an unknown one,
  a mistake in an expression, an action without its version; hover and completion with GitHub's words; the times of a
  `cron` line in words, beside it.
- **Outputs:** Jobs, a graph by what each job `needs`, with its runner, its steps and its matrix, and with which jobs an
  event starts; Triggers, when the workflow runs, in words, with its filters; Expressions, a table with the value of
  each `${{ }}` and each `if` that is known before a run, and what the others depend on.
- **Parameters:** `event`, the event that starts the workflow, its first one unless given; `ref`, the branch or the tag
  (`refs/tags/v2`), or for a pull request its branch. Without it the first branch that a push's filters name counts, or
  `main`. Both count for Jobs and Expressions, which take every job and step before as successful.
- **Limits:** whether an action, a secret, a variable or a runner exists is not checked, as only GitHub knows. A filter
  with a pattern, such as `release/**`, is named and not decided. A matrix is one job in the graph.
- **Download:** 0.3 MB.

<a id="messageformat"></a>
### MessageFormat 2

`messageformat`, `mf2` · messageformat 4.1.0

A message of [Unicode's MessageFormat 2](https://messageformat.unicode.org/), the standard for texts that a program shows in
many languages. It is formatted for a language and for values, and a table shows every plural form that it takes.

- **Editor:** each mistake in plain words, also a missing `*` variant and an unknown function; hover, which says what a
  function or an option does and which numbers take a plural form such as `few`; completion of functions, options,
  variables and plural forms; formatting. Long lines wrap.
- **Outputs:** Message, the text, each part linked to its place, and which variant was taken; All forms, a table over
  numbers and languages, with the plural form of each and the variant that it takes.
- **Input:** the arguments are languages and values, as in `argv="pl count=3 name=Ada"`. Message is in the first language,
  and All forms in each. Without a language they are English, and in All forms also Polish and Arabic. A date without a
  value has a sample one; a text without one shows its variable's name, as the standard asks.
- **Parameters:** `number`, in Message for each number that the arguments do not name.
- **Tests:** a line for each text that has to come, the arguments first: `pl count=3 => Masz 3 pliki.` What counts is the
  text that the reader's message gives, not how it is written. The marks for the direction and the kind of a space do not
  count.
- **Limits:** the functions of the standard only, and none that a program brings. Numbers, dates and plural forms are the
  browser's, so their details can differ from one browser to another. The library's invisible marks for the direction
  around a value are left out. Markup such as `{#b}` is checked and not shown.
- **Download:** 0.06 MB.

<a id="sparql"></a>
### SPARQL

`sparql`, `rq` · Oxigraph 0.5.14

Queries over a graph of facts, such as "Alan Turing's advisor is Alonzo Church", each a triple of RDF. Oxigraph answers
them in the browser. A page without data has a small graph of logicians, their advisors and their universities.

- **Editor:** the language server [qlue-ls](https://github.com/qlever-dev/qlue-ls): errors in the syntax; a prefix that
  is not declared, with a quick fix; a selected variable that the pattern does not have; completion of the names in the
  data that fit the pattern so far; on hover a name's triples; rename, references, folding and formatting.
- **Outputs:** Answers, a table, or Yes or No for `ASK`; for `CONSTRUCT` and `DESCRIBE` the new graph as a drawing and
  in Turtle; for an update the triples that it adds and removes. Data, the graph that is asked, drawn and as text.
- **Files:** every file beside the query that ends in `.ttl`, `.nt`, `.nq`, `.trig`, `.rdf` or `.jsonld` is loaded, in
  place of the logicians. An update changes the graph for its own run only.
- **Tests:** a query with the right answers. The reader's may be written otherwise and name its variables otherwise.
  The order counts if yours has `ORDER BY`. To find out answers that are only written down, change the data: begin your
  query with the line `## name`, and then add updates, each under a line `## name` of its own.
- **Limits:** no network, so no `SERVICE`, no `LOAD` and no public endpoint such as Wikidata's. The facts are taken as
  they are written: nothing is concluded from a schema or an ontology. A drawing shows 60 names at most.
- **Download:** 2.0 MB, 0.9 MB of it for the editor.

## Input, files, sessions and tests

The examples are in Python. Each goes into a page as it stands, once the page
[loads the elements](../README.md#use-them-on-a-site). Another language is another word in `language="…"`.
Paidia's [examples](https://github.com/paidia-dev/paidia/blob/main/docs/examples.md) are whole pages to copy, by use.

### Input

A page shows fields for the input and the arguments when the playground has the attribute
[`inputs`](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md#input). This one has a field for the
standard input, with a name in it:

```html
<paidia-playground language="python" inputs="stdin">
  <pre><code>name = input()
print("Hello,", name)</code></pre>
  <template data-stdin>Ada</template>
</paidia-playground>
```

- In a language marked under "Asks" in [the comparison](#compare-the-languages), a program takes a line from the reader
  while it runs, if the page and the reader gave no input.
- Where it says "with JSPI" there and the browser has none, a page with the field says that the input must be typed
  before Run. A page without the field says that the program runs without input.
- A program in any other language reads what was given before Run. If nothing was given, BQN, ClojureScript, Dart,
  Elpi, Forth, Haskell, Idris 2, JavaScript, Logo, Lua, OCaml, OxCaml, PHP, Prolog, R and TypeScript say at the
  first read that the program runs without input.

### Files

A page puts [files beside the code](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md#files-beside-the-code),
which the reader can open there. The playground needs the attribute `notes` for them:

```html
<paidia-playground language="python" notes>
  <pre><code>import csv

for row in csv.DictReader(open("stock.csv")):
    print(row["fruit"], row["count"])</code></pre>
  <template data-file="stock.csv">fruit,count
apples,3
pears,5
</template>
</paidia-playground>
```

What is wrong in such a file is said in the code, where it names the file. A
file with the code's own name (`main.py`) is not read. The editor reads the files too, except in Nix and Elpi.

### Sessions

Playgrounds that name one session
[share what they define](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md#cells-that-build-on-earlier-cells),
as the cells of a notebook do. Here the second knows `prices` once the reader has run the first:

```html
<paidia-playground language="python" session="shop">
  <pre><code>prices = [3, 5, 8]</code></pre>
</paidia-playground>
<paidia-playground language="python" session="shop">
  <pre><code>sum(prices)</code></pre>
</paidia-playground>
```

The page `/notebook/` of the site of examples shows it.

### Tests

An [exercise](https://github.com/paidia-dev/paidia/blob/main/docs/playgrounds.md#exercises) has hidden tests, and Check
gives a verdict for each:

```html
<paidia-playground language="python">
  <pre><code>def double(x):
    return 0</code></pre>
  <template data-tests>
def test_double():
    assert double(2) == 4
  </template>
</paidia-playground>
```

You write the tests as others who use the language write theirs. A failure says what was expected and what came. A test
that raises an error fails, and the others still run. What a program prints during a check is not shown, and is never
taken for a verdict.

## In the reader's language

On a page in one of Paidia's 27 languages besides English, each package shows the titles of its tabs and options
in that language: "Ausgabe" for "Output" on a German page. The names of its examples, and what a program or a
compiler prints, stay as they are. A site can
[give other titles](https://github.com/paidia-dev/paidia/blob/main/docs/styling.md#titles-of-tabs-options-and-examples).

## Compare the languages

Under "Asks" stands whether a program can stop and wait for a line from the reader. A language that is not marked
under Files works on one file. Lean and Rocq with MathComp need a server of your site.

<!-- compare: checks.docs-languages holds this table equal to the packages' manifests -->
| Language | Input | Arguments | Asks | Files | Tests | Session |
|---|---|---|---|---|---|---|
| [Abella](#abella) | | | | yes | | |
| [Agda](#agda) | | | | | | |
| [AlphaTex](#alphatex) | | | | | yes | |
| [ARM assembly (A64)](#arm64) | yes | | yes | | yes | |
| [Beancount](#beancount) | | | | | | |
| [BQN](#bqn) | yes | yes | | | | |
| [C](#c) | yes | yes | with JSPI | yes | | |
| [C#](#csharp) | yes | yes | | | | |
| [C++](#cpp) | yes | yes | with JSPI | yes | | |
| [Calculi](#calculus) | | | | | | |
| [Catala](#catala) | | | | | | |
| [Cedar](#cedar) | | | | yes | yes | |
| [Chess](#chess) | | | | | | |
| [Clingo](#clingo) | yes | yes | | | | |
| [ClojureScript](#clojurescript) | yes | yes | | | yes | |
| [Common Lisp](#common-lisp) | yes | yes | yes | | | |
| [CSS](#css) | | | | yes | | |
| [D2](#d2) | | | | yes | | |
| [Dart](#dart) | yes | yes | | | | |
| [DBML](#dbml) | | | | | | |
| [Effekt](#effekt) | | | | | | |
| [egglog](#egglog) | | | | | | |
| [Elixir](#elixir) | yes | yes | yes | | yes | |
| [Elpi](#elpi) | yes | yes | | yes | | |
| [English prose](#english) | | | | | yes | |
| [Erlang](#erlang) | yes | yes | yes | | yes | |
| [F#](#fsharp) | yes | yes | | | | |
| [Formulas (LaTeX)](#latex-math) | | | | | yes | |
| [Forth](#forth) | yes | | | | | |
| [Fortran](#fortran) | yes | yes | with JSPI | | | |
| [GitHub Actions](#github-actions) | | | | | | |
| [Gleam](#gleam) | | | | | yes | |
| [GLSL](#glsl) | | | | | | |
| [Go](#go) | yes | yes | yes | | yes | |
| [Go (board game)](#go-game) | | | | | | |
| [Graphviz (DOT)](#dot) | | | | | | |
| [Haskell](#haskell) | yes | yes | | yes | yes | |
| [HTML](#html) | | | | yes | | |
| [Idris 2](#idris2) | yes | yes | | | | |
| [Ink](#ink) | | | | yes | | |
| [Java](#java) | yes | yes | yes | yes | yes | |
| [JavaScript](#javascript) | yes | yes | | yes | yes | |
| [jq](#jq) | yes | yes | | | | |
| [Koka](#koka) | yes | | | | | |
| [Lean 4](#lean) | yes | yes | | | yes | |
| [Linear logic](#linear-logic) | | | | | | |
| [LLVM IR](#llvm-ir) | yes | yes | with JSPI | | yes | |
| [Logic](#logic) | | | | | | |
| [Logo](#logo) | yes | | | | | |
| [Lua](#lua) | yes | yes | | | | |
| [MessageFormat 2](#messageformat) | | yes | | | yes | |
| [MiniZinc](#minizinc) | yes | yes | | | | |
| [MIPS assembly](#mips) | yes | yes | yes | | yes | |
| [Modal logic](#modal-logic) | | | | | | |
| [Molecules (SMILES)](#smiles) | | | | | yes | |
| [Nix](#nix) | yes | yes | | yes | yes | |
| [OCaml](#ocaml) | yes | yes | | | yes | yes |
| [OpenQASM](#openqasm) | | | | | yes | |
| [OxCaml](#oxcaml) | yes | yes | | | yes | yes |
| [PHP](#php) | yes | yes | | | | |
| [Prolog](#prolog) | yes | yes | | | yes | |
| [Python](#python) | yes | yes | with JSPI | yes | yes | yes |
| [Python with Manim](#python-manim) | yes | yes | with JSPI | yes | yes | yes |
| [Q#](#qsharp) | | | | | yes | |
| [R](#r) | yes | yes | | yes | | |
| [RISC-V assembly](#riscv) | yes | yes | yes | | yes | |
| [Rocq](#rocq) | | | | | yes | |
| [Rocq with MathComp](#rocq-server) | | | | | yes | |
| [Ruby](#ruby) | yes | yes | with JSPI | | yes | |
| [Rust](#rust) | | | | | | |
| [Rzk](#rzk) | | | | | | |
| [Scala](#scala) | | yes | | | | |
| [Scheme](#scheme) | yes | yes | | | yes | |
| [Shell](#shell) | yes | yes | | yes | | |
| [SMT-LIB](#smtlib) | | | | | | |
| [SPARQL](#sparql) | | | | yes | yes | |
| [SQL](#sql) | | | | | | |
| [Standard ML](#sml) | yes | | | | | |
| [Twelf](#twelf) | | | | | | |
| [TypeScript](#typescript) | yes | yes | | yes | yes | |
| [Typst](#typst) | | | | yes | | |
| [Uiua](#uiua) | yes | yes | | | yes | |
| [WebAssembly](#wat) | | yes | | | | |
| [x86-64 assembly (GNU syntax)](#x86-64-gas) | yes | yes | yes | | yes | |
| [x86-64 assembly (NASM)](#x86-64) | yes | yes | yes | | yes | |
| [Zig](#zig) | yes | yes | with JSPI | yes | yes | |
| [λ-calculus](#lambda) | | | | | | |
<!-- /compare -->
