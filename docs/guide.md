# Working on the languages

For people who add a language to this repository, or move one to a new version of its toolchain. In the
end the language has its package, its checks, a page on the site of examples, and an npm package.

If you only want to use the languages, see the [README](../README.md) and [nix.md](nix.md). If your
language is to live in its own project, all you need is Paidia's
[guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md).

- [Add a language](#add-a-language)
- [Move a language to a new version](#move-a-language-to-a-new-version)
- [In this repository](#in-this-repository): the files that a language touches
- [What else a language can have](#what-else-a-language-can-have): input, files, sessions, tests, stepping, libraries
- [Move Paidia to a new version](#move-paidia-to-a-new-version)
- [Tools, site and cache](#tools-site-and-cache)
- [Routes](#routes): which language is built how

## Add a language

1. **Read Paidia's [guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md) first.** It takes you
   from a runtime to a package: the protocol, a grammar, the build and the conformance kit. This page says what
   comes on top here.
2. **Look for a build that exists.** A language reaches the browser by a build or a compiler backend that others
   maintain, with small patches of ours at most. Check its licence against the list in
   `.claude/rules/licences.md`.
3. **Pick the [route](#routes)** that is closest, and read a language on it beside Paidia's templates.
4. **Write the files** of [the table below](#in-this-repository). Start with `languages/<id>/` and
   `modules/languages/<id>.nix`, and add the id to `packageIds` in `modules/flake-module.nix`.
5. **Build and check the one language** as you go:

   ```bash
   nix build .#lua                                       # the package
   nix build .#checks.x86_64-linux.lua-conformance       # the kit and every example
   e2e tests/lua.spec.ts                                 # its spec, in three browsers
   ```

6. **Describe it:** an entry in [languages.md](languages.md), a row in the README's table, and a decision in
   [plan.md](plan.md).
7. **Run `check`,** the gate before a commit. It builds and tests everything.

With a coding agent, Paidia's skill
[`new-language`](https://github.com/paidia-dev/paidia/tree/main/.claude/skills/new-language) helps with the steps to a
package.

## Move a language to a new version

1. **See what is newer.** `outdated ruby php` prints for each the version here, the newest one and where it asked.
   It changes nothing. Without names it asks for all.
2. **Read the head of `modules/languages/<id>.nix`.** It says where the version stands and, where more than a hash
   moves with it, what to do ("To move to a newer …"). Most toolchains are pinned there or in a file under `_<id>/`.
   Others are inputs of `nix/inputs/flake.nix`, or come with nixpkgs.
3. **Change the version and its hash,** and build: `nix build .#<id>`. If a patch no longer applies, see whether it is
   still needed.
4. **Run the language's checks.** `nix build .#checks.x86_64-linux.<id>-conformance`, then the others that the
   head of the module lists, each check of `modules/dev/checks.nix` that runs the language (`no-input`, `answers`, `long-print`),
   and `e2e tests/<id>.spec.ts`. If an example's expected text changes, read the change: it
   may be a fault of the build.
5. **Mend what names the version:** the entry in [languages.md](languages.md) (`checks.docs-languages` holds its
   version line, tabs and marks to the package; its download size is yours to measure), the README's row, and
   `npm/sizes.json` if the package grew by more than a tenth ([npm.md](npm.md#size)).
6. **Run `check`.** `checks.npm` fails where the new version drops a licence notice or brings a library
   ([npm.md](npm.md#licences)).

## In this repository

A language touches these files. Where a row begins with "if", many languages do not need it:

| File | What it gets |
|---|---|
| `languages/<id>/` | workers, grammar, examples, `source.json`, unit tests beside the code, and a vendored file's licence beside it |
| `modules/languages/<id>.nix` | [the package, its checks and its engine](#the-nix-module) |
| `modules/flake-module.nix` | `<id>` in `packageIds`. The playgrounds of the browser tests, the demo site and the language's page of examples are made from that list |
| `site/src/lib/playgrounds.ts` | if its language server formats, renames or offers code actions: a line in `SERVER_REQUESTS`, which puts the buttons on the site |
| `modules/dev/checks.nix` | if it runs programs: its id in the list of `long-print`, and [a program](#a-long-print) in `languages/long-print.check.ts` |
| the same | if a program reads input and [cannot wait for it](#input): its id in the list of `no-input` |
| the same | if an answer needs [a question of its own](#what-the-kit-does-not-ask): its id in the list of `answers`, and the question in `languages/answers.check.ts` |
| `nix/inputs/flake.nix` | if its toolchain is a flake input |
| `REUSE.toml` | if it has a patch, a vendored file or another file under a licence that is not this repository's: the path and the licence |
| `languages/titles.json` | each title that no other package has yet ([Titles in other languages](#titles-in-other-languages)) |
| `tests/<id>.spec.ts` | [a spec for the browsers](#the-spec) |
| `npm/sizes.json` | the size of its npm package ([npm.md](npm.md#a-new-language)). A language whose directory has another name than its id also takes a line in `modules/dev/npm.nix`, and a word in AGENTS.md's layout |
| `npm/licences.ts` | if its toolchain links a library that has no row there ([npm.md](npm.md#licences)) |
| `docs/languages.md` | an entry of the form that all have, its name in the list by kind at the top, and a row in the comparison. `nix build .#checks.x86_64-linux.docs-languages.table` prints the whole comparison |
| `docs/nix.md` | if it [takes libraries](#a-sites-own-libraries): a section, language by language |
| `README.md` | a row in the table of languages, and the number of languages at the top |
| `docs/guide.md` | its id in the list of [routes](#routes) |
| `docs/plan.md` | a row in the table of §1, and a decision: the route, what works and what does not, sizes, and why |

These checks notice what is missing: `docs-languages` an entry, a name in the list by kind, a row, the number or a route; `titles` a title; `npm` a size;
`outdated` a toolchain without a source for its newest version.

A worker imports `@paidia/worker` and `@paidia/protocol` and nothing else of the framework. Checks also use
`@paidia/core/conformance` and `/highlight`.

### The Nix module

`modules/languages/<id>.nix` opens with a header comment, and gives:

- `packages.<id>`, with the licence texts of the toolchain, and `<name>.SOURCE.txt` where one asks for the source
  (`_source.nix`). npm packages that only this language uses come by version and hash through `_npm-tarballs.nix`,
  and are not in the npm lock.
- `checks.<id>-conformance`, which is `lib.checkLanguage`: the conformance kit, and every example. Any other
  check stands beside it.
- `engines.<id>`, a function `pkgs: args: package` made with `lib.mkEngine`. It takes `id`, `name` and `aliases`,
  and arguments of its own, which the header names. `checks.ocaml-engines` builds two packages of one engine.
- a row in `toolchains`, which says where to ask for the newest version of what the package is built from.

The framework's library is `cp` in the module's arguments.

### The spec

`tests/<id>.spec.ts` tests only what a browser decides: a run, an error under the text, a recursion without end, and
input or an endless program where the language has them. It runs against Paidia's harness page (`window.harness`, typed in
`tests/harness.d.ts`).

- `test` comes from `tests/fixture.ts`, and fails when the page breaks its policy.
- `openHarness`, from there too, opens the harness page. Open any other page with `openPage` of
  `@paidia/core/testing`, never with `page.goto`, which can wait for ever in WebKit.
- `tests/prepare.ts` serves every package of `packages.playgrounds`, so there is nothing else to wire.

### A package that runs on a remote only

`lean` and `rocq-server` are in no list of ids.

- The module gives `lib.mkLanguage` a `remote` entry, and adds the package to `remotePackages`, so that its spec finds
  it.
- It tests with `cp.checkLanguageRemote` and `config.remoteTask` (`modules/dev/remote.nix`). That check starts the engine
  server with `tests/remote.ts` and drives the worker with Paidia's `startPackage(dir, { remote })`.
- The spec starts the remote and a page server that names it, as `tests/lean.spec.ts` does.
- The site has no page for it.

## What else a language can have

Most languages put the language server and the runner in two workers, so that a long run never holds up the editor.
The five logic packages are the larger kind of server in TypeScript: proofs built step by step through
`playground/action`, with sessions behind `ref` and `actions`.

### Runs at the same time

The playgrounds of a page share one worker, and the page may ask for a second run before the first has ended.
`sideBySide` of `serve()` says which may start at once:

- **Left out:** Run and the buttons of an item go in turn, each when the one before has ended. What an edit or the page
  asks for (the triggers `change` and `demand`) starts at once, as it must not wait for a long program.
- **`sideBySide: ["run", "tree"]`:** the runs of the outputs named start at once. All others go in turn, those of `change`
  and `demand` too.
- **`sideBySide: []`:** every output goes in turn.

Name an output if each of its runs has a state of its own, such as a worker or an instance. A program that waits for
input then holds up no other playground. Do not name one that uses what the worker has only once, such as its `console`
or the one instance of a compiler. Where every output does, give the empty list.

An interpreter can also take one program's state out and put another's in whenever their turns change, as Python's does
(`_switch` in `languages/python/runner.py`): before each step of a program, and wherever one goes on that was suspended
in the middle of a step.

The kit runs programs at the same time, which proves something only with one that waits. That is an example that does,
or the program that the check names (`waits.text` in `checkLanguage`).

### A program that waits

Print through `print` of `produce`: it shows what is there before a wait, and does not flood the page. The `main` of a
program compiled to JavaScript returns while the program waits. Its run goes on until its timers are over
(`languages/timers.ts`, as in `koka` and `effekt`).

### Input

A run that reads input declares `takes: ["stdin", "argv"]` on its output, in the module's `runOutput`. The worker then
gets `stdin` and `argv` in `produce`, as in `python` and `go`. An interpreter, a toplevel and the run of a compiled
language take both. A checker or a proof assistant takes neither. What a reader often sets, such as a limit or the
number of answers, is a parameter (`params`), so that they need not know the option: `clingo` and `minizinc` do it.

- **The kit** proves that the worker accepts them, and runs an example with the input that it names: `stdin`, a file, and
  `argv`.
- **A check:** `languages/<id>/input.check.ts` (copy `python`'s) is `checks.<id>-input`, which runs a program that reads
  both. `go`, `elpi` and `x86-64` do it in `<id>-behaviour`. `wat` takes `argv` alone and `forth` `stdin` alone, which
  their `check.ts` prove.
- **An example** `input.<ext>`, whose entry names its input (`stdin`, the path of `examples/input.stdin`). Its expected
  files are what it prints with that. Name arguments (`argv`, a list) only where the program means nothing without, as
  in `jq`: the menu of examples fills in `stdin` alone, and leaves out an example that names arguments. The site fills in
  both.
- **A program that asks while it runs** gets each line from `ctx.input()`, on a variant with the feature `input`, as in
  `go` and `java`. The lines are those of the page's input field or, where that is empty, the reader's. `arm64`'s
  `check.ts` proves both.
- **A program that cannot wait:** the worker calls `withoutInput` of `languages/ended.ts` at a read that finds nothing, and
  the language joins the list of `checks.no-input`, in `modules/dev/checks.nix`.

### How a run ended

Where the language does not say it, the text is ``ending(`${endedWith(status)}\n`)`` of `languages/ended.ts`. It does not
run into a line that the program left open. A row of `languages/answers.check.ts` (`checks.answers`) holds it.

Write nothing for a run that gave nothing: the page itself then shows "Nothing to show.", in its reader's language.

### A long print

A language that runs programs joins the list of `checks.long-print`, in `modules/dev/checks.nix`, with a program that prints 17 Mi characters in
`languages/long-print.check.ts`.

### What the kit does not ask

The kit asks one hover and one completion, and of an output only that it answers.

- Where a name may have other characters than letters, digits and `_`, the option `wordCompletion` asks for such a name,
  and so for the manifest's `wordChars`.
- An output's text, a hover from a second source, or what a completion puts in is asked in the language's own check, or by
  a row of `languages/answers.check.ts`.

### A message with two places

Where a tool says of a mistake what stands elsewhere, such as the first of two declarations, the editor's diagnostic has that
place as LSP's `relatedInformation` (the framework's D267), with the tool's words for it, and the message leaves it out. A
place in a file that the reader cannot open has the URI `playground://outside/<file>`: the page shows the file's name and the
line. Without a file it shows the words alone. A run's own text stays as the tool wrote it.

### Files beside the code

A language whose runs read the files, and whose editor marks no code as wrong for using one, says `readsFiles: true` in
its manifest, and has an example with `files`.

- **The kit's option `documentContext`** is a program that has an error while a file is missing (`zig`, `typst`). Where the
  editor only warns, the language's behaviour check proves it (`r`, `shell`).
- **An error in a file:** what a server written with `serve()` finds wrong there goes through `inFile` of
  `languages/beside.ts`. It becomes one diagnostic at the place that names the file, and begins with the file's name and
  line.
- **`checks.<id>-files`** (`modules/languages/_files.nix`) runs `languages/<id>/files.check.ts` on the helper
  `languages/files.check.ts`: a function from a file, the same program without the file, an error in the file, and the next
  program, which sees none of the last one's files.

### Sessions

An interpreter or a toplevel can keep an environment for the playgrounds of a page that name one session. It declares
`session: true` on the output. Its worker takes `session` in `produce`, and serves `reset` and `release`. Each session has
its own environment, and a run without one gets a new one. The kit checks that much.

The language adds `languages/<id>/session.check.ts` on the helper `languages/sessions.ts`, as `checks.<id>-session`. It
proves what a cell run again gives; what Stop, a time limit, a crash and an error leave; input and libraries in a session;
and the memory of 200 runs. `tests/notebook.ts` holds the cells of its spec. Copy `python`'s or `ocaml`'s.

### A page's tests

A language with a Run declares a second output, `check`, made by `tests.output` of `modules/languages/_tests.nix`. It has
the title "Tests", `tests: true`, the trigger `run`, and the kinds verdicts and diagnostics. It has no `takes` and no
`session`. If two runs can go on at once, `sideBySide` names it beside `run`. The worker gets the tests as `ctx.tests`.

- **The author writes what the language's people write**, with the test library that the package has. Where
  there is none, a helper of ours takes the names of the usual one, and only those that an exercise needs.
- **The tests see every name of the reader's code.** Where the language's own tests see only the public ones, as in
  Gleam, so do these. The reader's code sees no name of the tests. The program's top level runs first if the language
  runs it on import. Its `main` does not run.
- **Verdicts go through `Checks`** (`languages/checks.ts`), one for each test, as each ends. Their order is that in which
  the language runs them: the file's, but Go's examples come last. `begin` names the test, so the limit counts for it
  alone. A test that its author switched off has a verdict of `skipped`, with the reason. One that the reader's program
  can skip while it runs has failed.
- **A comparison gives two values**, `expected` and `got`, as the language writes them. The page puts the words
  around them in its reader's language. `message` is for what the test's author or the runtime says.
- **Not through stdout.** What the program prints is dropped, so it can neither forge a verdict nor hide one.
- **An error of the reader's code** is a diagnostic at its line. If the check does not reach the tests because of it, its
  status is `error`.
- **A tests file that does not compile** is one verdict that failed, under the file's name, with the line and the
  compiler's words. The same holds where it uses a name that the reader's code lacks.
- **A program that runs in spite of what its compiler refuses** has a failed verdict under its own name, and its tests
  run. This is so for TypeScript's type errors, also those in the page's hidden lines.
- **Assembly has one form for the group** (`languages/expectations.ts`): a line for each thing that the program
  leaves, such as `a0 = 9`, `table = 1, 2, 3`, `output = "9"` or `exit = 0`. A new machine gives its `State`: the
  bits of a register, where a label is and how much memory it has.
- **A prover says what a proof rests on:** the tests state the theorems, and a gap, an axiom of the reader's own
  or another statement fails. Ask the prover's own command; do not search the text.

The language proves this in two places. Copy `python`'s:

- **An example "Tests":** `examples/tests.<ext>`, its `tests`, and the verdicts in `expected.check`. From it the kit also
  makes a check without tests and one without the code.
- **`checks.<id>-tests`** runs `languages/<id>/tests.check.ts` on the helper `languages/tests.check.ts`. For a package that
  runs on a remote, the helper takes `remote`.

### Titles in other languages

A package gives the titles of its outputs, options, values, parameters, parts and groups in English, in its `source.json` or
its module. `languages/titles.json` has the same titles in the 27 other languages of the framework. Each package's build
makes its files `l10n/<tag>.json` from there. `checks.titles` lists each title that the table lacks, and each entry
that no package uses.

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

### How the language is typed

This is the manifest's `editor`. Two of its fields need a decision for each language:

- **`quotes`:** name `'` or the backtick only where it always begins a string or a character. Without the field `"` alone
  closes itself.
- **`indentAfter`:** the texts after which the language's formatter puts the next line further in. Name none that also
  ends another line, such as Fortran's `do` in `end do`.

`lineNumbers = false` leaves out the numbers beside the lines. It is for a text with numbers of its own, which these would
be taken for: a game of chess.

### Stepping

A proof assistant that checks a document in steps declares the features `steps`, `checking`, `inspect` and `viewRange` on
its worker's variant, and serves their methods. Its goals at a place are those after the last sentence that begins
before it, so none are open at the start of the text. They must not depend on how far the check has come.

- **`rocq`** steps a sentence at a time, and says what coq-lsp is still checking. It gives its goals as the kind of that
  name, each name a tag whose detail `playground/inspect` gives. Its goals output follows the cursor (`follow: "cursor"`).
- **`abella`** does the same a command at a time, from states that it keeps, and needs no `viewRange`.
- **`agda`** takes a module whole. It declares only `inspect`, and gives the goals after a check, from Agda's holes. Its
  examples check (`verify.ts`) asks a name's detail.

On the first example the kit checks that the manifest's features are the worker's, and the answers of `playground/step`,
`playground/checking` and `playground/viewRange`. It does not check `playground/inspect`, as it lists no goals kind.
`tests/abella.spec.ts` steps in three browsers. The site gives a package with `steps` the step controls.

### A site's own libraries

What a site can add to each language is in [nix.md](nix.md#add-libraries). To give another language that:

- `modules/languages/_libraries.nix`, whose header lists the arguments, takes a `languages/<id>/libraries.ts`. That file says
  what a library must be, and makes its files.
- `languages/libraries.ts` is how a worker reads them.
- `modules/languages/_libraries-check.nix` makes `checks.<id>-libraries`. It runs a program with one library and one source,
  asks the editor about both, and builds one that must fail. It also tells `cache-push` what to push for the language. A
  check of another shape names two packages with libraries in `passthru.sites` for that.
- A worker opens the text of a definition only in its language's standard library (`languages/library-text.ts`).

Python and R differ: each of Python's wheels and R's packages comes when a program first needs it. Python installs what
the program imports with Pyodide's `loadPackagesFromImports`, from the package's own files (`packages/`), which are
fetched by the hashes of Pyodide's lock file. `turtle` comes in the same way, from an archive that is built here
(`docs/plan.md` L170). A new wheel needs its licence checked, in `licences` of `modules/languages/_python/package.nix`.
R builds each package in a native R of the same version, then compiles its C, C++ and Fortran for the browser.

## Move Paidia to a new version

The framework's code comes in two ways:

- **The flake input `paidia`:** its `lib`, its modules, `packages.npm-core` and `packages.test-harness`.
- **The npm packages that it builds,** which `node_modules` installs from the store (`lib.npmOverrides`). A package's parts are
  built with `packages.node-modules-workers`, which has only `@paidia/protocol`, `@paidia/worker` and Shiki's three packages
  (`lib.npmWorkerOverrides`). So a change to the framework's UI leaves every language's package, and its entry in the binary
  cache, as it was (`checks.language-inputs`). A check that needs the rest says `full = true`.

Shiki's packages compile each grammar when the package is built. The build's log says why one cannot be, and
`languages/grammar-rules.ts` writes its rules another way.

After a change in the framework that this repository needs, move the lock with `nix flake update paidia`. If the dependencies of
its npm packages changed, also write the npm locks again, at the root and in `site/` (the framework's procedure, in its
`modules/dev/consumer.nix`):

1. Link each framework package that the lock names: `nix build paidia#npm-core --out-link .paidia-core`, and so for `npm-protocol`
   and `npm-worker`. `site/` also takes `npm-astro`.
2. `npm install --install-links=false` reads the linked packages again. A plain `npm install` keeps the lock's entries.
3. `npm install --install-links=true` writes each back as `file:.paidia-<name>`, which `lib.npmOverrides` replaces. `.npmrc` sets
   `package-lock-only`, so both write the lock alone.
4. Remove the links. `npm ls --package-lock-only --install-links=true` lists one `@paidia/core`, and the lock holds no
   `/nix/store` path.

## Tools, site and cache

- **Two locks.** `flake.lock` has nixpkgs, flake-parts and the framework. `nix/inputs/flake.lock` has every other input: OxCaml's
  opam repositories, Rust's toolchains, GHC's WebAssembly backend. `nix flake update --flake ./nix/inputs` moves the second, and `up`
  both.
- **The site of examples** is `site/`, built by `nix build .#site`.
- **The template for a site** is `templates/site/`. `checks.site-template` builds it with this repository's languages, so change it
  with whatever it uses. To try it as a user does, run `nix flake init -t path:<this repository>` in an empty directory, and there
  each command with `--override-input languages path:<this repository>`.
- **The binary cache.** The maintainer runs `cache-push` after `main` has moved. It pushes what a site fetches: the packages, and the
  parts that a package with libraries is built from. Then it checks that each path is there, and names any that is not. It needs a
  Cachix token with write access, in `CACHIX_AUTH_TOKEN` or stored with `cachix authtoken`. `cache-push --list` needs none: it prints
  the paths and their sizes, and uploads nothing.
- **The npm packages** and their releases are in [npm.md](npm.md).

## Routes

Which language is built how. Read one on your route beside Paidia's templates. The reasons for each are in
[plan.md](plan.md); those of the first languages are among the framework's
[decisions](https://github.com/paidia-dev/paidia/tree/main/docs/decisions), D22 to D31, D37 and D42 to D48.

A server in TypeScript on a C program built by Emscripten:

- `lua`
- `scheme`
- `sql`: SQLite's own `ext/wasm`
- `prolog`: SWI-Prolog's own Emscripten build
- `php`: with php.net's own options
- `glsl`: glslang and SPIRV-Cross, the commands themselves. The browser draws
- `r`: R's own build with webR's patches, its Fortran by LLVM's Flang
- `jq`: jq-wasm's recipe
- `forth`: Gforth, with a patch that stands in for guard pages
- `smtlib`: Z3's own CMake build, a C++ library, with a small C++ file for the calls
- `clingo`, `minizinc`: each project's own CMake build, the command itself, with a worker for each
  run (`languages/command.ts`)
- `nix`'s runner: Nix's own evaluator, whose sources are compiled without its build, with a small command in
  C++ and stand-ins for what a page lacks; a worker for each run (`languages/command.ts`)
- `python`'s runner: Pyodide
- `python-manim`: the same with ManimGX, whose player is a renderer of the package. It is made by `_python/package.nix`, as
  `python` is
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
- `english`: Harper's own crate for the browser, compiled without its trained models
- `beancount`: rustledger, by its own npm package
- `cedar`: its authorizer, validator, formatter and language server
- `openqasm`, `qsharp`: Microsoft's Quantum Development Kit, whose build is its npm package. Two packages of one source,
  `languages/qdk/`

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
- `dot`: Graphviz as WebAssembly (@viz-js/viz), with dot-language-support for the editor
- `d2`: D2's own WebAssembly, from its npm package
- `dbml`: DBML's compiler and exporters (@dbml/parse, @dbml/core), with `dot`'s Graphviz for the drawing
- `chess`: chess.js, with doken for the tokens
- `go-game`: npm packages for the board game Go, which read its notation (@sabaki/sgf, slf-parser) and know its rules
  (@sabaki/go-board)
- `github-actions`: GitHub's own language server and its parser of workflows
- `messageformat`: the library of that name
- `smiles`: RDKit, by the WebAssembly build that its project puts on npm
- `latex-math`: Temml, and Speech Rule Engine for the words and the Braille
- `alphatex`: alphaTab, which draws and plays, and its own language server behind a short bridge
- `ink`: inkjs, the compiler and the engine of ink
- `html`, `css`: VS Code's two language services, with parse5, html-validate and css-tree; the browser draws the page.
  Two packages of one source, `languages/html/`

A server in TypeScript on libraries in WebAssembly, as npm has them:

- `sparql`: Oxigraph for the answers, and qlue-ls for the editor, which asks Oxigraph for the names in the data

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
- `catala`: an interpreter in OCaml with an entry for the web of its own, and its language server, in one script by
  js_of_ocaml, under two servers in TypeScript
- `rocq`: an existing worker (coq-lsp) behind an adapter
- `rocq-server`: a native server on a remote (rocq-lsp) behind the adapter of `rocq`
- `lean`: a native server on a remote (`lake serve`) behind an adapter in TypeScript, which would serve
  a browser build unchanged
- `x86-64`, `x86-64-gas`: a compiler's libraries (LLVM's assembler and linker), called by a small C++
  file and compiled with the WASI SDK, and C programs built by Emscripten (Blink, NASM), one instance a
  run, under a server in TypeScript
