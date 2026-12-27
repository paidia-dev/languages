# Adding a language

The ready-made languages of [Paidia](https://github.com/paidia-dev/paidia),
and how to add one. The framework's `docs/guide.md` is the route to a language package (a
runtime, the protocol, a grammar, the build, the kit); read it first. This guide is what a
language in this repository adds to it, and the list of routes: the package on each route is
the example to read beside the framework's templates.

## Routes

Each language is `languages/<id>/` and `modules/languages/<id>.nix`, with its decision in the
framework's `docs/decisions/` (D22 to D31, D37, D42 to D48, each `D<n>.md`) or, for a later one,
in this repository's `docs/plan.md`.

A server in TypeScript on a C program built by Emscripten:

- `lua`
- `scheme`
- `sql`: SQLite's own `ext/wasm`
- `prolog`: SWI-Prolog's own Emscripten build
- `php`: with php.net's own options
- `r`: R's own build with webR's patches, its Fortran by LLVM's Flang
- `jq`: jq-wasm's recipe
- `forth`: Gforth, with a patch that stands in for guard pages
- `smtlib`: Z3's own CMake build, a C++ library, with a small C++ file for the calls
- `clingo`, `minizinc`: each project's own CMake build, the command itself, with a worker for each
  run (`languages/command.ts`)
- `nix`'s runner: Nix's own evaluator, whose sources are compiled without its build, with a small command in
  C++ and stand-ins for what a page lacks; a worker for each run (`languages/command.ts`)
- `python`'s runner: Pyodide
- `idris2`: Chez Scheme's kernel, which runs the compiler and its language server, idris2-lsp, as Idris
  compiles them by default
- `bqn`: CBQN's own Emscripten target
- `common-lisp`: ECL's own Emscripten target, with a patch for the float errors WebAssembly has not

A server in TypeScript on a Rust crate built by wasm-bindgen:

- `wat`: wasm-tools, a small crate over its parser, validator and printer
- `logic`, `linear-logic`, `modal-logic`, `lambda`, `calculus`: deduxit, one build, five packages that
  differ by `config.json`
- `gleam`: the compiler and its language server
- `rust`: rust-analyzer
- `nix`'s editor: nil, its analysis and handlers behind a small crate, for WASI
- `python`'s editor: ty
- `shell`'s runner: Bashkit
- `uiua`: the interpreter, compiler and formatter
- `egglog`: its engine, parser and type checker

A server in TypeScript on GHC's WebAssembly backend:

- `haskell`, `agda`, `koka`
- `rzk`: the checker and the language server of Rzk's library, one reactor
- `shell`'s checks: ShellCheck
- `nix`'s formatter: nixfmt's library

A server in TypeScript on a Java program, compiled to JavaScript by TeaVM:

- `riscv`, `mips`: RARS and MARS, two packages of one source, `languages/mars/`

A server in TypeScript on a compiler or interpreter in JavaScript:

- `javascript`: TypeScript 6
- `effekt`: Scala.js
- `sml`: SOSML
- `clojurescript`: its own compiler, which compiles itself
- `logo`: jslogo
- `html`, `css`: VS Code's two language services, with parse5, html-validate and css-tree; the browser draws the page.
  Two packages of one source, `languages/html/`

Routes of one language or two:

- `scala`: a compiler built by Scala.js's WebAssembly backend (WasmGC, JSPI), the Scala 3 compiler and
  the Scala.js linker in one module (EPFL's fork), driven through its own worker protocol by a server
  in TypeScript
- `dart`: a compiler (dart2wasm) and a language server written in Dart, both compiled by that compiler
  (WasmGC); each program is a WebAssembly module in a worker of its own. Dart takes no `import` after
  a declaration: hidden lines that declare something import what the reader may need
- `java`: a compiler and a linker in one WebAssembly GC module, made from Java by TeaVM (OpenJDK's
  javac and TeaVM, `teavm-javac`), under a server in TypeScript
- `typescript`: a compiler's official WASI build as its own language server (TypeScript 7's
  `tsc.wasm`, `tsc --lsp`), its input suspended on JSPI; the compiler's API for browsers without
  (`typescript/wasm`)
- `c`, `cpp`: a command-line compiler built for WASI (clang and lld in one module, YoWASP's build), run
  once per command over files in memory by a server in TypeScript; the editor has clangd, as its own
  language server like `typescript`'s
- `fortran`: a command-line compiler built for WASI in the same way (Flang and lld), under the same
  server; the checks Flang has not are a pass over its intermediate code, in C++
- `zig`: a compiler that makes WebAssembly itself, and its language server ZLS, both in Zig and built for
  WASI by Zig's own build (`-Ddev=wasm`), under a server in TypeScript
- `llvm-ir`: the same module as `c`, which has LLVM's `opt` too; the editor and an interpreter are LLVM's own
  libraries behind a small C++ file, built for WASI; a program with 64-bit pointers is linked with
  Emscripten's C library, which has a build for them
- `go`: a toolchain (`cmd/compile`, `cmd/link`) and a language server (gopls) built for Go's own js
  port, each run in the worker as a process with files in memory
- `csharp`, `fsharp`: a compiler written in .NET (Roslyn, F#'s) and the reader's program, on .NET's
  own browser runtime, under a server in TypeScript; a runtime for each run (`languages/_dotnet`)
- `ruby`: an interpreter's own WASI build (CRuby, on wasi-sdk and Asyncify) under a server in TypeScript;
  its editor is a server in Ruby in the same module
- `arm64`: a compiler's libraries (LLVM's assembler), called by a small C++ file and compiled with the
  WASI SDK, and a simulator in JavaScript (ASim) taken out of its page, under a server in TypeScript
- `twelf`: a Standard ML program built by MLton for WASI, with a small file of exports in Standard ML,
  under a server in TypeScript
- `erlang`, `elixir`: Erlang's own compiler and library, run by a virtual machine built by
  Emscripten, under a server in TypeScript: the BEAM in the threads of an isolated frame (Popcorn);
  `erlang` has a second variant on a smaller one, AtomVM, on JSPI
- `typst`: a server in Rust, JSON-RPC by hand, as the framework's `templates/rust`
- `ocaml`, `oxcaml`: a toplevel built by wasm_of_ocaml, with a js_of_ocaml variant to fall back to,
  under a TypeScript server; Merlin by js_of_ocaml
- `abella`, `elpi`: programs in OCaml with a web build of their own, compiled by wasm_of_ocaml, with
  a js_of_ocaml variant to fall back to, under a server in TypeScript: a prover's library behind a
  small adapter in OCaml, and an interpreter's web runner and its language server
- `rocq`: an existing worker (coq-lsp) behind an adapter
- `rocq-server`: a native server on a remote (rocq-lsp) behind the adapter of `rocq`
- `lean`: a native server on a remote (`lake serve`) behind an adapter in TypeScript, which would serve
  a browser build unchanged
- `x86-64`, `x86-64-gas`: a compiler's libraries (LLVM's assembler and linker), called by a small C++
  file and compiled with the WASI SDK, and C programs built by Emscripten (Blink, NASM), one instance a
  run, under a server in TypeScript

`clojurescript` is not Clojure on the JVM, and has no alias `clojure`: a program for the JVM may be
refused or print something else. A page that teaches Clojure should say so, and point to
[ClojureScript's differences](https://clojurescript.org/about/differences).

Most put the language server and the runner in two workers, so a long run never holds the
editor. The logic packages are the larger server of the TypeScript kind: proofs built step by
step through `playground/action`, sessions behind `ref` and `actions` (the framework's D37).

## In this repository

A language touches these files, besides its own:

| File | What it gets |
|---|---|
| `languages/<id>/` | workers, grammar, examples, `source.json`, unit tests beside the code; a vendored file's licence beside it. Imports of the framework are its npm packages' (`@paidia/worker` and `/protocol` in a worker; `@paidia/core/conformance` and `/highlight` in checks) |
| `modules/languages/<id>.nix` | a header comment; `packages.<id>`, `checks.<id>-conformance` (`lib.checkLanguage`: the conformance kit, every example too) and any other check; the licence texts of the toolchain in the package, and `<name>.SOURCE.txt` where one asks for the source (`_source.nix`); in `toolchains`, where the newest version of what it is built from is to be asked, for the command `outdated`; `engines.<id>` (`pkgs: args: package`, with `id`, `name` and `aliases`: `lib.mkEngine`); the framework's library is `cp` in the module's arguments |
| `languages/titles.json` | each title that no other package has yet (below, "Titles in other languages") |
| `modules/flake-module.nix` | `<id>` in `packageIds`, from which the playgrounds of the browser tests, the demo site and its page of the language's examples are made |
| `npm/sizes.json` | the size of its npm package ([npm.md](npm.md), "A new language"); a language whose directory has another name than its id, also a line in `modules/dev/npm.nix` |
| `tests/<id>.spec.ts` | a spec: what a browser decides (L94), so a run, an error under the text, and a recursion without end, input or an endless program where the language has them, against the framework's harness page (`window.harness`, typed in `tests/harness.d.ts`). `test` comes from `tests/fixture.ts` and fails when the page breaks its policy; `openHarness` there opens the harness page, and `openPage` of `@paidia/core/testing` any other, never `page.goto`, which can wait for ever in WebKit; `tests/prepare.ts` serves every package of `packages.playgrounds`, so nothing else needs wiring |
| `docs/plan.md` | a decision: the route, what works and what does not, sizes, and why |
| `README.md` | a row of the languages' table (sizes in brotli, `nix build .#<id>`), and one of the input's if its run takes some |
| `docs/guide.md` | a line in the list of routes above |

A package that runs on a remote only (`lean`, `rocq-server`) is in no list of ids: its module gives
`lib.mkLanguage` a `remote` entry, tests with `cp.checkLanguageRemote` and `config.remoteTask`
(`modules/dev/remote.nix`; its check starts the engine server with `tests/remote.ts` and drives
the worker with the framework's `startPackage(dir, { remote })`), and adds the package to
`remotePackages`, so that its spec finds it. The spec starts the remote and a page server that
names it, as `tests/lean.spec.ts` does. The site has no page for it.

`check` builds and tests all of it; `e2e tests/<id>.spec.ts` runs the browsers.
`checks.docs-languages` fails when a language is missing from README's table or from the
list of routes above, `checks.outdated` when nothing in `toolchains` is for it.

**Runs at the same time.** The playgrounds of a page share one worker, and the host may ask for a second
run before the first has ended. `sideBySide` of `serve()` says which may start at once:

- **Left out:** Run and the buttons of an item go in turn, each when the one before has ended. What an
  edit or the page asks for (the triggers `change` and `demand`) starts at once, as it must not wait for a
  long program.
- **`sideBySide: ["run", "tree"]`:** the runs of the outputs named start at once. All others go in turn,
  those of `change` and `demand` too.
- **`sideBySide: []`:** every output goes in turn.

Name an output if each of its runs has a state of its own, such as a worker or an instance: a program
that waits for input then holds up no other playground. Do not name one that uses what the worker has
only once, such as its `console` or the one instance of a compiler; where every output does, give the
empty list. An interpreter can also take one program's state out and put another's in whenever their
turns change, as Python's does (`_switch` in `languages/python/runner.py`): before each step of a
program, and wherever one goes on that was suspended in the middle of a step. The kit runs programs at the same time, which proves something only with one that waits: an
example that does, or the program that the check of a language that can wait names (`waits.text` in
`checkLanguage`).

**A program that waits.** Print through `print` of `produce`: it shows what is there before a wait,
and does not flood the page. The `main` of a program compiled to JavaScript returns while the program
waits. Its run goes on until its timers are over (`languages/timers.ts`, as `koka` and `effekt` do).

**Input.** A run that reads input declares `takes: ["stdin", "argv"]` on its output in the
module's `runOutput` (the worker then gets `stdin` and `argv` in `produce`), as `python` and `go`
do. An interpreter or a toplevel takes both; a compiled language
takes both on its run step; a checker or a proof assistant takes neither. The kit proves that the
worker accepts them, and runs an example with the input it names (`stdin`, a file, and `argv`). The
language adds `languages/<id>/input.check.ts` (copy `python`'s), a `checks.<id>-input` that runs a
program reading both (`go`, `elpi` and `x86-64` do it in `<id>-behaviour`), and an
example named `input.<ext>`, whose manifest entry names the input (`stdin`, the path of
`examples/input.stdin`). Its expected files are what it prints with that. The menu of examples fills in
`stdin` alone and leaves out an example that names arguments (`argv`, a list), so name them only where the
program means nothing without (`jq`). The site fills in both. (`wat`
takes `argv` alone, a call of an exported function, and `forth` `stdin` alone, which their `check.ts`
prove.) A program that reads while it runs gets each line from `ctx.input()`, on a variant with the
feature `input`, as in `go` and `java`: the lines of the page's input field, or, where that is
empty, the reader's, asked for as the program needs them. `arm64`'s `check.ts` proves both.
Where a program cannot wait, the worker calls `withoutInput` of `languages/ended.ts` at a read that finds nothing,
and the language joins the list of `checks.no-input`. How a run ended, where the language does not say it, is
``ending(`${endedWith(status)}\n`)`` of the same file, which a line that the program left open does not run into; a row of
`languages/answers.check.ts` (`checks.answers`) holds it.

**What the kit does not ask.** The kit asks one hover and one completion, and of an output only that it answers. Where a
name may have other characters than letters, digits and `_`, the option `wordCompletion` asks for such a name, and so for
the manifest's `wordChars`. An output's text, a hover from a second source, or what a completion puts in is asked in the
language's own check, or by a row of `languages/answers.check.ts` (`checks.answers`).

**A long print.** A language that runs programs joins the list of `checks.long-print`, with a program that prints
17 Mi characters in `languages/long-print.check.ts`.

**Files beside the code** (the framework's D179, D237). A language whose runs read them, and whose editor
marks no code as wrong for using one, says `readsFiles: true` in its manifest, and has an example with
`files`. The option `documentContext` of its conformance check is a program that has an error while a file is
missing (`zig`, `typst`). Where the editor only warns, its behaviour check proves it (`r`, `shell`).

**Files beside the code** (L91). What a server written with `serve()` finds wrong in a file goes through `inFile` of
`languages/beside.ts`: one diagnostic at the place that names the file, which begins with the file's
name and line. `languages/<id>/files.check.ts` on the helper `languages/files.check.ts` is
`checks.<id>-files` (`modules/languages/_files.nix`): a function from a file, the same program without the
file, an error in the file, and the next program, which sees none of the last one's files.

**Sessions** (the framework's D98). An interpreter or a toplevel can keep an environment for the
playgrounds of a page that name one session. It declares `session: true` on the output, and its worker
takes `session` in `produce` and serves `reset` and `release`. Each session has its own environment, and
a run without one gets a new one. The kit checks that much. The language adds
`languages/<id>/session.check.ts` on the helper `languages/sessions.ts`, and `checks.<id>-session`: what
a cell run again gives, what Stop, a time limit, a crash and an error leave, input and libraries in a
session, and the memory of 200 runs. `tests/notebook.ts` holds the cells of its spec. Copy `python`'s or
`ocaml`'s.

**A page's tests** (the framework's D193; L67). A language with a Run declares a second output, `check`
(`tests.output` of `modules/languages/_tests.nix`: title "Tests", `tests: true`, trigger `run`, the kinds verdicts and diagnostics, no `takes`, no `session`),
and names it in `sideBySide` beside `run` if two runs can go on at once. Its tests are `ctx.tests`.

- **The author writes what the language's people write**, with the test library that the package has. Where
  there is none, a helper of ours takes the names of the usual one, and only those that an exercise needs.
- **The tests see every name of the reader's code**, or the public ones where the language's own tests see no
  more (Gleam), and it sees none of theirs. The program's top level
  runs first if the language runs it on import; its `main` does not run.
- **Verdicts go through `Checks`** (`languages/checks.ts`), one for each test, in the order in which
  the language runs them (the file's; Go's examples come last) and as each ends. `begin` names the test, so the limit counts for it alone. A
  test that its author switched off has a verdict of `skipped`, with the reason. One that the reader's program can
  skip while it runs has failed.
- **A comparison gives two values**, `expected` and `got`, as the language writes them. The page puts the words
  around them in its reader's language. `message` is for what the test's author or the runtime says.
- **Not through stdout.** What the program prints is dropped, so it can neither forge a verdict nor hide one.
- **Whose mistake.** An error of the reader's code is a diagnostic at its line, and with it a check that
  does not reach the tests has the status `error`. A tests file that does not compile is one verdict that failed, under the
  file's name, with the line and the compiler's words, also where it uses a name that the reader's code lacks.
  A program that runs in spite of what its compiler refuses (TypeScript's type errors, also those in the page's
  hidden lines) has a failed verdict under its own name, and its tests run.
- **Assembly has one form for the group** (`languages/expectations.ts`, L92): a line for each thing that the program
  leaves, such as `a0 = 9`, `table = 1, 2, 3`, `output = "9"` or `exit = 0`. A new machine gives its `State`: the
  bits of a register, where a label is and how much memory it has.
- **A prover says what a proof rests on** (L92): the tests state the theorems, and a gap, an axiom of the reader's own
  or another statement fails. Ask the prover's own command; do not search the text.
- **It proves this** with an example "Tests" (`examples/tests.<ext>`, its `tests`, and the verdicts in
  `expected.check`), from which the kit also makes a check without tests and one without the code;
  `languages/<id>/tests.check.ts` on the helper `languages/tests.check.ts` (its `remote` for a package that runs on one),
  and `checks.<id>-tests`. Copy `python`'s.

**Titles in other languages** (the framework's D205; L70). A package's `source.json` or module gives the
titles of its outputs, options, values, parts and groups in English. `languages/titles.json` has the same
titles in the 27 other languages of the framework, and each package's build takes its files
`l10n/<tag>.json` from there. `checks.titles` lists each title that the table lacks, and each entry that no package uses.

- **A new title** gets an entry under `titles`: the English title, a `note` that says what a reader sees
  under it, and a word in each language. Another agent checks the words, by the note. Keep a tab's word
  short, at most one and a half times the English one where the language allows it.
- **A name** (of a language, a tool or a format: `JSON`, `LLVM IR`) goes into the list `names` and is the same everywhere.
- **One title, one meaning.** Packages that say "Output" share one entry. Take a title that the table has
  where it says the same; where it would say another thing, choose another English title. One entry may
  serve two uses if one word fits both; its note then names both ("Optimization").
- **The framework's words** (its `locales/<tag>.json`) come first: "Problems" is its word for the list of
  problems, "Check" is built on the word of its Check button.
- **In English everywhere**: the names of examples, and the package's name and description.

**How the language is typed** (the framework's D227; L75) is the manifest's `editor`. Two of its fields need
a decision for each language. `quotes`: name `'` or the backtick only where it always begins a string or a
character; without the field `"` alone closes itself. `indentAfter`: the texts after which the language's
formatter puts the next line further in; none that also ends another line, such as Fortran's `do` in
`end do`.

**Stepping** (the framework's D95). A proof assistant that checks a document in steps of its
own declares the features `steps`, `checking`, `inspect` and `viewRange` on its worker's variant
and serves the methods: `rocq` steps a sentence at a time, says what coq-lsp is still checking,
and gives its goals as the goals kind, each name a tag whose detail `playground/inspect` gives;
its goals output follows the cursor (`follow: "cursor"`). `abella` does the same a command at a
time, from states it keeps, and needs no `viewRange`. On the first example the kit checks
that the manifest's features are the worker's, and the answers of `playground/step`,
`playground/checking` and `playground/viewRange`; it skips `playground/inspect`, as it lists
no goals kind. `tests/abella.spec.ts` steps in three browsers. The site
gives a package with `steps` the step controls. A checker that takes a module whole declares only
`inspect` and gives the goals kind: `agda` after a check, from Agda's holes; its examples check
(`verify.ts`) asks a name's detail.

The framework's code comes in two ways: the flake input `paidia` (its `lib`, its
modules, `packages.npm-core` and `packages.test-harness`), and the npm packages it builds, which
`node_modules` installs from the store (`lib.npmOverrides`; `packages.node-modules-workers`, which
builds a package's parts, installs the two scoped packages with `lib.npmWorkerOverrides`, L9, L10; with
Shiki's three packages it also compiles each grammar, L14; the build's log says why one is not, and
`languages/grammar-rules.ts` writes its rules another way, L73). After a change in the framework
that this repository depends on, move the lock: `nix flake update paidia` here. If the
packages' own dependencies changed, write the npm locks again, at the root and in `site/` (the
framework's procedure, in its `modules/dev/consumer.nix`):

1. Link each framework package the lock names: `nix build paidia#npm-core --out-link
   .paidia-core`, and so for `npm-protocol` and `npm-worker` (`site/` also `npm-astro`).
2. `npm install --install-links=false` reads the linked packages again (a plain `npm install`
   keeps the lock's entries).
3. `npm install --install-links=true` writes each back as `file:.paidia-<name>`, which
   `lib.npmOverrides` replaces. `.npmrc` sets `package-lock-only`: both write the lock alone.
4. Remove the links. `npm ls --package-lock-only --install-links=true` lists one
   `@paidia/core`, and the lock holds no `/nix/store` path.

## Two engines of one language

A site that needs two sets of libraries (say, a lesson on optics and one on parsers) builds
two packages from the same engine, each under its own id, name and aliases:

```nix
perSystem = { config, pkgs, ... }: {
  paidia.languages = {
    ocaml-optics = {
      engine = "ocaml";                    # the id is the attribute's name
      name = "OCaml with optics";
      aliases = [ "optics" ];
      libraries = [ config.packages.optics ]; # the site's own library
    };
    ocaml-parsers = {
      engine = "ocaml";
      aliases = [ "parsers" ];
      libraries = [ pkgs.ocamlPackages.angstrom ];
    };
  };
};
```

Without the module: `inputs.languages.engines.ocaml pkgs { id = "ocaml-optics"; … }`. Every
engine takes `id`, `name` and `aliases`. A language with arguments of its own names them in the
header of `modules/languages/<id>.nix`; the others take only these.

```html
<paidia-playground language="optics">…</paidia-playground>
<paidia-playground language="parsers">…</paidia-playground>
```

Each package has its own toplevel, interfaces for Merlin and downloads: a program that uses
the other's library is an error there ("Unbound module"). Ids and aliases are unique on a
site: OCaml's `aliases` defaults to `[ "ml" ]`, so give each package its own, or `[ ]`.
`checks.ocaml-engines` builds two such packages and tests this.

Contributions merge: an engine's `libraries` and `sources` concatenate (lists) or join by name (attribute sets);
`extensions` concatenate. Two modules that both
set one name, or both set an argument that is not a collection (such as Haskell's
`language`), are an error.

## A site's own libraries

A site adds libraries to a language when it builds the package (L61). Two arguments of the engine
name them:

- `libraries`: published packages, a list. An entry is a package or a path; where nixpkgs has a set
  for the language, also a name in it.
- `sources`: the site's own code, by the name a program imports. A path, or a flake input
  (`inputs.mine`, `inputs.mine + "/src"`).

```nix
paidia.languages = {
  lua = { libraries = [ "inspect" ]; sources.greeting = ./greeting; };
  prolog = { libraries = [ (pkgs.fetchFromGitHub { … }) ]; sources.greeting = ./greeting; };
  go = {
    libraries = [ { module = "rsc.io/quote"; version = "v1.5.2"; hash = "sha256-…"; } ];
    sources."example.com/greeting" = ./greeting;
  };
  javascript = { libraries = [ ./npm ]; sources.greeting = ./greeting.ts; };
  rocq = { libraries = [ "coq-record-update" ]; sources.Mine = ./Mine; };
  scala = {
    libraries = [ { dep = "com.lihaoyi::fansi::0.5.1"; hash = "sha256-…"; } ];
    sources.greeting = ./greeting;
  };
  gleam = { libraries = [ ./gleam ]; sources.greeting = ./greeting; };
  ruby = { libraries = [ "rainbow" ]; sources.greeting = ./greeting.rb; };
  scheme = { libraries = [ "lassik-string-inflection" ]; sources.greeting = ./greeting; };
  sql.sources.shop = ./shop.sql;
};
```

| Engine | `libraries` | `sources` | What cannot be there |
|---|---|---|---|
| Lua | names in `pkgs.lua55Packages`; packages with their modules under `share/lua/5.5`; sources with a rockspec | a file, or a directory of modules: `greeting/polite.lua` is `greeting.polite` | a library with a C part |
| Prolog | packs: directories with `pack.pl` and `prolog/` | a file, `library(greeting)`, or a directory, `library(greeting/polite)` | a pack with a C part |
| Go | modules, `{ module; version; hash; }`: the hash is of the module proxy's files, for the module and all it needs (`lib.fakeHash` first, then the one Nix names); `packages = [ "." "sub/dir" ]` takes a part | a directory of packages, by import path | cgo |
| JavaScript, TypeScript | directories with a `package.json` and its `package-lock.json`: every entry of `dependencies`; `{ src = ./npm; imports = [ "preact" "preact/hooks" ]; }` names modules | a TypeScript or JavaScript file, or a directory of them, checked strictly | a package that needs Node.js's modules; in TypeScript also one without types |
| Rocq | names in `pkgs.rocqPackages_9_1`; packages with a `src`; sources with a `_CoqProject` or a `dune` theory | a directory, `From Mine Require Import Greeting.`, or a `.v` file | a library with an OCaml plugin, so MathComp 2 |
| Rocq on a remote | names in `pkgs.rocqPackages_9_3`; packages made with that set, OCaml plugins included; sources as in Rocq | as in Rocq | a plugin in a source: it takes a package |
| Fortran | sources of modules: a file, or a directory, of which `src` is taken where there is one | the same (`{ mine = ./mine; }`); a program uses the modules by their own names | a main program, which is left out |
| Zig | directories with a `build.zig` and its `build.zig.zon`, and those they need: every module their build scripts offer | a file, or a directory with `root.zig` or `<name>.zig`; it can import the other modules by their names | a module that links C or that a build makes; a build script that asks for more than a target |
| Scala | `{ dep; hash; }`: `dep` in the words of Scala's build tools, for Scala 3 and Scala.js 1, and the hash of it with all it needs from Maven Central (`lib.fakeHash` first, then the one Nix names); a jar, or a directory of jars | a `.scala` file or a directory of them, each with a `package` and none with a main method; compiled with each program | a library for the JVM alone, or one that needs npm; a library's macros do not run, so neither does `derives` where it is one |
| Gleam | directories with a `gleam.toml` and the `manifest.toml` that `gleam deps download` writes: every entry of `dependencies`; with a `src`, the package itself | a module, a directory of modules (`greeting/polite.gleam` is `greeting/polite`), or a Gleam package; with JavaScript of their own (`.mjs`) | a package that needs Node.js's modules, or Erlang |
| Ruby | names of nixpkgs' gems, those of its set `rubyPackages_4_1`, which work now although nixpkgs does not have that set yet; gems as `pkgs.buildRubyGem` makes them; sources with a gemspec | a `.rb` file, `require "greeting"`, or a directory, `require "greeting/polite"` | a gem with a C part |
| Scheme | names in `pkgs.akkuPackages`; packages like them, or sources, with R7RS libraries (`.sld`) | a `.sld` file or a directory of them: `greeting/polite.sld` is `(greeting polite)` | a library with a C part, or for R6RS alone |
| SQL | | databases: a script of SQL, which the build runs, or an SQLite file; `ATTACH 'shop' AS shop` opens a copy of `shop`, which ends with the run | extensions of SQLite, which are C |
| Lean, on a remote | names in `pkgs.leanPackages`, built by the package's Lean; or a function of that set, for a package at another revision (below) | a `.lean` file, `import Greeting`, or a directory of modules: `Greeting/Polite.lean` is `Greeting.Polite` | a revision that this Lean does not compile |
| OCaml, OxCaml | findlib libraries, `[ pkgs.ocamlPackages.angstrom ]` | a dune library (a `dune` file with `(library (name mine))`) | |
| R | names in `pkgs.rPackages` (below) | an R package, a directory with a `DESCRIPTION` file: `library(mine)` takes it. A name that is not the one in `DESCRIPTION` stops the build | a package that calls a C function which Emscripten does not have |
| Haskell | `hs: [ hs.lens ]` | a cabal package, `mine.cabal` at the directory's root (or `{ src = ./mine; dependencies = [ … ]; }`) | |
| Koka, Effekt | | a file is the module of that name (`{ "my/lib" = ./lib.kk; }`); a directory's modules are named by their paths below it (`{ my = ./my; }` gives `my/a` from `./my/a.kk`), the root module being `./my.kk` beside it | a module that needs a C or JVM library |
| Idris 2 | names of Idris's own packages (`contrib`, `linear`); others as nixpkgs' `buildIdris` makes them | a file is the module of that name; a directory's modules are named by their paths below it (`{ My = ./My; }` gives `My.A` from `./My/A.idr`) | a package with a C part |
| C#, F# | NuGet packages, `.nupkg` files by hash | `{ mine = ./mine; }`: a directory, or a list of files, becomes the assembly `mine.dll`. F# compiles the files in that order, a directory's by name (`1-Line.fs`, `2-Basket.fs`) | what .NET lacks in a browser |
| Dart | packages, unpacked archives of pub.dev, with all they depend on (below) | `{ mine = ./mine; }`: a Dart package, `pubspec.yaml` at the directory's root and its libraries in `lib/`, imported as `package:mine/…` | |
| Common Lisp | | `{ mine = ./mine.lisp; }`: a file, compiled to ECL's bytecode, for `(require "mine")`; it can ask for another in the same way | |
| Nix | sources, `fetchFromGitHub { repo = "flake-utils"; … }`, found as `<flake-utils>` | `{ mine = ./mine; }`: a file or a directory, found as `<mine>` | a file that does not parse; packages of nixpkgs |
| Python | names in Pyodide's lock file (below) | | what Pyodide has no wheel of |

What holds for the rows down to Lean's:

- **The build stops** at a library that does not compile or needs what a browser lacks. The message
  has the library's name and the reason:
  `paidia: prolog: native: it has a C part (twice.c), which the SWI-Prolog of a page cannot load`.
- **The editor knows them** as the run does: errors, hover and completion, where the language has
  them (Scala has errors alone). A definition in a library of the site's own does not open: a worker
  gives the text of a definition only in its language's standard library (Go's and Dart's so far,
  `languages/library-text.ts`; the framework's D187).
- **A library that is not there** is the tool's own error, followed by the list of what is:
  `This playground has inspect, greeting.polite.`
- **Contributions of several modules merge**, as below. A library named twice in two versions, or
  with the name of a source, is an evaluation error.
- **Nothing is fetched** when a page runs. A package that asks a server for data builds, as the
  build cannot see that; its request fails in the page.
- **Every file loads with the engine**, whether the program imports the library or not. Python's wheels and
  R's packages do not: each comes when a program first needs it.
- **The licences are the site's to decide on.** The build refuses none. Its log names each library's
  licence and size: `lua: inspect 3.1.3-0: licence MIT: 9.3 kB, 2.7 kB to download, 1 module`. The
  package's `libraries.json` lists the same (`license`), and the text lies beside the library's files
  (`licenseText`) where its source has one. An npm library's names every package bundled into it.
  "Not found" means that neither the package nor a known text at the root of its source says it.
- **Without either argument** a language's package is the one the binary cache has.

**What the site builds, for every language of the table.** A package with libraries is a new one, so the
site's machine builds it. The binary cache has the compilers and the other parts for it (L65): what is
left is to compile the libraries and to check the package. That takes under two minutes, for Agda
about four, and for R some 15 with `ggplot2` and `dplyr`, as each R package is compiled twice. The parts
are downloaded once: 55 MB that all languages share, and 174 MB for R, some 30 MB for Scala, 15 MB or
less for any other.

The cache lacks the parts of these, which the site then builds as well:

| Language | To build its parts, once |
|---|---|
| OxCaml | 60 minutes |
| Lean, on a remote | 32 minutes |
| Go | 7 minutes |
| Haskell | 5 minutes |
| Rocq, also on a remote; TypeScript; C#, F# | a minute or less |

nixpkgs has Lean's packages for the version of its own Lean, which may be older than this
repository's. Where one does not compile, take the revision for this one:

```nix
paidia.languages.lean.libraries = lean: [
  (lean.batteries.overrideAttrs {
    version = "4.37.0";
    src = pkgs.fetchFromGitHub {
      owner = "leanprover-community";
      repo = "batteries";
      tag = "v4.37.0";
      hash = "sha256-…";
    };
  })
];
```

`checks.<id>-libraries` runs a program with one library and one source, asks the editor about both,
and builds one that must fail. For another language: `modules/languages/_libraries.nix` (its header
lists the arguments) with a `languages/<id>/libraries.ts`, which says what a library must be and
makes its files; `languages/libraries.ts`, with which a worker reads them; and
`modules/languages/_libraries-check.nix`, which also tells `cache-push` what to push for the language. A
check of another shape names two packages with libraries in `passthru.sites` for that (L65).

Koka compiles every module of `sources` with the standard library when the package is built.
`onReject = "fail"` (the default) stops the build at a module the compiler rejects and names
it; `"skip"` leaves the module out, names it in the build log, and compiles the rest again
(a module that imports a skipped one is skipped too). Koka's compiler on this build differs
from a native one: it targets JavaScript only, so a module that needs a C or JVM library
(`std/os/*`) fails, and a run refuses a program whose generated JavaScript has the compiler's
known self tail call bug (the framework's D59). Such a module starts anew with each run, its state too.

Nix's `libraries` lists published libraries as sources: `fetchFromGitHub { repo = "flake-utils"; … }` is
found as `<flake-utils>`, or by its `pname`. Every `.nix` file must parse and the library itself must
import; otherwise the build stops with Nix's words. `<nixpkgs>` is always nixpkgs' `lib` alone. The editor
does not look into libraries.

Dart's `libraries` lists published packages, each a directory of the same form: the archive that
`https://pub.dev/api/archives/<name>-<version>.tar.gz` gives, unpacked. Nothing resolves versions, so
list what a package depends on too. Each public library of these packages is compiled when the engine is
built, and an error stops the build with the compiler's words.

## Python's packages

`libraries` names Pyodide's own wheels by their names in Pyodide's lock file (L28):

```nix
paidia.languages.python.libraries = [ "numpy" "Pillow" "matplotlib" ];
```

The package then holds those wheels and their dependencies (`packages/`), fetched by the
lock's sha256, and the lock cut to them. A run installs what the program imports, with
Pyodide's `loadPackagesFromImports`, from the package's own files: no index, no network. An
import of a package not named is `ModuleNotFoundError`. `plt.show()` shows each figure as an SVG
image in the output. ty sees the packages that carry types (PEP 561), so the editor checks and
completes `np.` too. A wheel is downloaded when a program first imports it, not with the engine: numpy,
Pillow and matplotlib are 13 MB together. What ty needs of them adds 0.9 MB to the editor's download. The licence texts the wheels do not carry (FreeType's, Qhull's, Agg's and the fonts')
ship in `licenses/`, with `licenses/index.json` naming the text of each licence. A name whose
licence `modules/languages/python.nix` has not checked (`licences`) is an evaluation error; the table holds numpy, Pillow, matplotlib and their dependencies, sympy
and mpmath.

## R's packages

`libraries` names R packages by their names in nixpkgs' `rPackages`, which are CRAN's with `.` as `_`
(L42):

```nix
paidia.languages.r.libraries = [ "ggplot2" "dplyr" "MASS" ];
```

The build installs each with what it needs, and with the site's own of `sources`, in a native R of the
same version. It then compiles their C, C++ and Fortran for the browser. A package that does not compile
there, or that calls a C function which Emscripten does not have, stops the build with its name and the
reason. One that opens a connection or starts a process builds, and gives R's error when a program uses that.

A program takes a package with `library()`; the editor completes and explains its functions, from its help
pages. A package is downloaded when a program first names it, with those it needs, and not with the engine.

R's recommended packages (`MASS`, `Matrix`, `lattice`, `nlme`, `survival` and the others) are named the
same way: without them `library(MASS)` is R's own error.

## Native checks of a Haskell package

The Haskell package's `passthru.native = { ghc; flags; fileName; }` is what a site's own
check needs to compile as the page does: the newest native release of the page's GHC branch, the `-X`
flags (the default language and extensions) and the name GHC's messages give the document
(`fileName`, "Main.hs" unless the engine says otherwise; a name without a directory).

## Cells and exercises in OCaml

`lib.checkExercises` (the framework's guide, "Checking a site's cells and exercises") works on
any package. For the OCaml package, `lib.ocamlCheck pkgs` is the Check library as the findlib
package `playground-check` (module `Check`), so native runs of the same tests use the same API.
