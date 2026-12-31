# languages: the plan

The ready-made language packages for Paidia. The framework's decisions record the architecture
and every decision up to the split, the languages' included: each is `docs/decisions/D<n>.md`
there, and its `docs/plan.md` lists them. This file points
to them and holds the decisions made here since. Numbers are `L1`, `L2`, … and stay.

## 1. Decisions made before the split

They are the framework's, under their numbers (`github.com/paidia-dev/paidia`,
`docs/decisions/D<n>.md`):

| Language | Decision |
|---|---|
| OCaml | D22, several engines and steps D62, the Check library D60, references, rename and signatures L126 |
| Koka | D23, fip diagnostics and wrong JavaScript refused D59 |
| Effekt | D24, 0.89.0 L25, 0.90.0 L81, 0.91.0 L120 |
| OxCaml | D25; the editor as for OCaml L126 |
| Haskell | D26, local packages, a Compile output and the native GHC D58; Stop L63 |
| JavaScript, TypeScript | D27, JavaScript's errors in the editor L118 |
| Python | D28, Pyodide's packages L28, bytecode and syntax tree L119, steps L141, turtle L170 |
| Python with Manim | L171 |
| Rocq | D29; 9.3 with MathComp, on a remote L46 |
| Agda | D30, Agda 2.9.0 built from its release and staying between texts L27, answers from the last check L81, colours and places of names L125 |
| Abella, Elpi (after the split) | L56 |
| Rust (check only) | D31 |
| Logic, linear logic, modal logic, λ-calculus, calculi (deduxit) | D37, the evidence in panes D56 |
| SQL | D42, SQLite's own WebAssembly build L22 |
| Prolog | D43, SWI-Prolog 11 from its source L26, terms as trees L145 |
| Gleam | D44, its own language server L29 |
| Lua | D45, steps L142 |
| PHP | L36 |
| R (after the split) | L42 |
| Standard ML | D46 |
| Typst | D47 |
| Scala (after the split) | L30 |
| Dart (after the split) | L52 |
| Ruby (after the split) | L33, steps L143 |
| Go (after the split) | L37 |
| Zig (after the split) | L43 |
| ARM assembly (after the split) | L51 |
| RISC-V and MIPS assembly (after the split) | L49 |
| Erlang (after the split) | L45 |
| Elixir (after the split) | L45 |
| C#, F# (after the split) | L53, references, rename and imports L150 |
| Scheme | D48 |
| C, C++ (after the split) | L34, structs in memory L165 |
| LLVM IR (after the split) | L48, steps with values and memory L166 |
| Fortran (after the split) | L54 |
| Shell (after the split) | L39 |
| SMT-LIB (after the split) | L40 |
| clingo, MiniZinc (after the split) | L55; answer sets as graphs L147 |
| Rzk (after the split) | L57 |
| Twelf (after the split) | L57 |
| Java (after the split) | L38 |
| The site | D36 |
| Lean | D21, native on a remote first L23 |
| WebAssembly, jq, Forth | L35 |
| Uiua, BQN, egglog, ClojureScript, Logo, miniKanren | L41 |
| x86-64 assembly (after the split) | L50 |
| Idris 2 | L58 |
| Common Lisp | L59 |
| Nix (after the split) | L44 |
| HTML, CSS (after the split) | L68 |
| Chess | L99 |
| Go, the board game | L100 |
| GitHub Actions | L101 |
| MessageFormat 2 | L102 |
| Formulas (LaTeX) | L103 |
| Molecules (SMILES) | L104 |
| OpenQASM, Q# | L105 |
| Ink | L106 |
| English prose | L107 |
| SPARQL | L108 |
| Cedar | L109 |
| Graphviz | L110 |
| D2 | L111 |
| DBML | L112 |
| Catala | L113 |
| Beancount | L114; the expenses as bars L146 |
| AlphaTex, sheet music | L115 |
| Symbols by name: Agda, BQN, Lean, Rzk | L116 |
| The state of an assembly program | L98, L117 |
| The steps of a run: Forth | L140 |
| Python's `turtle` | L170 |
| Python with Manim | L171 |
| GLSL | L172 |

The partition for the inputs and the engine vocabulary are D70; the split itself is D72.

## 2. Decisions

### L1. A repository of its own, on the framework's published interfaces (2026-12-04)

Split from `paidia` as its D72 describes. The framework gives this repository four
things, and no other path crosses:

- the flake input `paidia` (its `lib`, `flakeModules.default`, `packages.npm` and
  `packages.test-harness`);
- its npm packages: `@paidia/worker` and `@paidia/protocol` (L10), and
  `paidia/*` imports: `conformance`, `highlight` and `testing` (the engine, client, router and
  node-worker helpers a package's checks drive; the highlighter; the test server);
- the `paidia` command, which the npm package installs;
- the harness page the browser tests drive.

Why: a language here is built as a site or any other project would build one, so what the
framework offers is tested by its own heaviest user. The npm package comes from the store
through `lib.npmOverrides` and `file:.paidia`, as the framework's guide (§6) describes.

**Amended 2026-12-17 (L18).** The npm imports are `@paidia/core/conformance`, `/highlight` and
`/testing`, from the package `@paidia/core` (`file:.paidia-core`, `packages.npm-core`).

### L2. The flake module fills the framework's registry (2026-12-04)

`flakeModules.default` imports the framework's module and sets `paidia.engines` to this
repository's `engines`; `engines.<id>` is `pkgs: args: package` as before (`lib.mkEngine`). The options of `paidia.languages.<name>`
are the framework's, so a site changes its input and nothing else.

Why: the framework's module stays language-neutral; engines here are an attribute set a site
may extend with its own (`engines = inputs'.languages.engines // { … }`).

### L3. The packages build with the framework's `config.npmTask` (2026-12-04)

A check that runs Node on a package's worker (the conformance kit, the behaviour tests, the
exercises' catch) is `config.npmTask` with `files = [ … ]` and the installed npm package, not a
source tree that includes the framework's `packages/`. Why: the framework's sources are an
input, not a path in this tree, and `node_modules/paidia` is exactly what a site
gets. A check says `full = true` (L9).

### L4. The browser tests drive the framework's harness (2026-12-04)

`tests/prepare.ts` builds the directory the specs serve: `packages.playgrounds` (every
language, the frames, the element), the framework's `packages.test-harness` (the harness page
and its script) and two small pages (scopes, a chat's items with the logics; the second until L94). The specs call
`window.harness` (typed in `tests/harness.d.ts`); `tests/serve.ts` starts the full and the
no-header servers with `startTestServer` of `paidia/testing`. Why: the harness changes with the framework and one
copy is tested there; the specs here test packages.

**Amended 2026-12-17 (L18).** `startTestServer` comes from `@paidia/core/testing`.

### L5. The site has no docs pages (2026-12-04)

`site/` shows every language's examples as playgrounds on pages of this repository. The guide,
the protocol and the hosts' notes are the framework's: the site links to them. Why: they would
be copies of files that change there.

### L6. A built directory references no store path (2026-12-04)

The framework's D74 applies to every language here: `packages.playgrounds` lists itself alone in
`nix path-info -rs`, so copying or substituting it moves no toolchain and no `node_modules`.

- Each Vite build sets `resolve.preserveSymlinks`, so the module comments of an unminified
  bundle name `node_modules/…`, not the store path it links to.
- Each Rust crate (`rust-analysis`, `typst-wasm`, `gleam-compiler`, `ty-wasm`) passes
  `lib.rustRemapFlags` in its rustflags. Rust-analyzer's and Typst's `.cargo/config.toml` set
  the target's rustflags, which `CARGO_BUILD_RUSTFLAGS` does not override, so those two set
  `CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS` and repeat the flags of the config file.
- `lib.mkLanguage` and `lib.mkPlaygrounds` fail the build on any reference, so a new language
  or a new tool that writes a store path is caught when it is added.

Why: a site's CI that substitutes or copies the directory paid for a 3.3 GiB closure to move
352 MiB of static files.

### L7. A public binary cache holds what a site fetches (2026-12-04)

The Cachix cache `paidia` (<https://paidia.cachix.org>, public key
`paidia.cachix.org-1:8nN9nLJeh2GZU7xmBZT16aSqcBaI2wGMNZHVew72TIM=`) holds
`packages.playgrounds` and what it is made of: each language's package, the frame and the
element. The author pushes them from a machine that has built them, with `cache-push`, after
`main` moves (the author's choice of 2026-12-04). A site's CI reads the cache with no secret.

- **Only what a site fetches.** `cache-push` pushes `packages.playgrounds` and the outputs of
  its direct inputs. None of them names the store (L6), so each pushes alone, and the whole is
  about 350 MiB compressed. Compilers, toolchains and sources are not pushed.
- **Checked after the push** (2026-12-05). Twice `cache-push` finished without the four paths
  that had changed reaching the cache; pushing them by name with `cachix push` worked. The cause
  is not known. It now asks each cache for every path afterwards (this one, or cache.nixos.org
  for what cachix skips) and fails, naming the paths, when one is missing.
- **A site hits the cache only on this flake's nixpkgs:** `inputs.nixpkgs.follows =
  "<this input>/nixpkgs"` in the site. A language the site enables with no arguments is then
  the same derivation as `packages.<id>` here, and is fetched. A language with arguments of
  the site's own (`libraries`, `sources`) is a new derivation, which the site builds,
  compilers included. The reverse (this flake following the site's nixpkgs) changes every hash.
- **Not CI.** A hosted GitHub runner has too little disk and time for this build: its inputs
  are 35 GiB, and the first run would build compilers from source for hours, against a 6-hour
  limit. Pushing every path a build makes, so that a later run builds only what changed, is
  20.7 GiB uncompressed (3.3 GiB compressed without sources and unpacked toolchains), more than
  the cache's 5 GiB should spend on what no site fetches.
- **Where.** A Cachix organization, `paidia-dev`, with its own storage (5 GiB; Cachix drops
  the least recently used paths beyond it).

**Amended 2026-12-22 (L65).** `cache-push` also pushes what a site with libraries of its own builds
from, compilers included, but for a few languages. So such a site builds only its libraries and its
package. `packages.playgrounds` itself is no longer pushed: it is a second copy of every package
(491 MB compressed), which a machine that has the packages writes in seconds. A push of everything is
about 0.9 GB compressed.

**Amended 2026-12-28 (L97).** A site takes a language without arguments from the cache with any nixpkgs and on any
machine. Only one with arguments needs this flake's nixpkgs.

### L8. opam sources come from opam's archive cache first (2026-12-04)

The OxCaml toolchain's scope (`modules/languages/_oxcaml/toolchain.nix`) fetches every source,
a package's own and its extra sources, from <https://opam.ocaml.org/cache> first and its
upstream second, as opam itself does. Why: a build on a fresh machine failed when an
upstream under maintenance answered 200 with a page of its own; the checksum failed, and
fetchurl tries the next URL only when a download fails. A fixed-output path is named by its
checksum and its name, and the name stays the upstream's, so no output path changed.

### L9. A package's builds see the framework's protocol and worker only (2026-12-04)

Every package's derivation changed with any file of the framework, a stylesheet included, so
each framework bump rebuilt every language's workers and pushed them all to the cache again
(L6, L7), although the packages were byte-identical. The cause was the `node_modules` the
workers are built in, which installed the framework's whole npm package. The framework's D77
adds `packages.npm-workers` (only `paidia/protocol` and `/worker`) and
`lib.npmWorkersOverrides`. L10 replaces both with the scoped packages and `lib.npmWorkerOverrides`.

- **Two `node_modules` from one lock.** `packages.node-modules` installs the whole package
  (checks, tests, the site, the dev shell); `packages.node-modules-workers` installs the
  workers' part. `config.npmTask` uses the second unless given `full = true`, which every
  check does (`-sources`, `-behaviour`, `-limits`, `-messages`, `-structure`,
  `-engines`, the exercises, `unit`, `typecheck`, `e2e`): they import `paidia/conformance`
  or `/core`, or run `paidia`. The default is the narrow one so that a build that forgets
  nothing keeps the cache entry; a check that forgets `full` fails to find its module.
- **Held by `checks.language-inputs`**, the framework's `lib.checkLanguageInputs` over every
  package here: no framework file outside its protocol layer, worker library and builder is
  among a package's inputs.
- **Verified** with throwaway changes to the framework's stylesheet, elements and core: of the
  88 packages, only `playgrounds`, `site`, `test-harness` and `node-modules` changed
  derivation; every language package kept its derivation path and, for `lua`, its bytes.

### L10. The workers import the scoped packages (2026-12-05)

The framework's D82 publishes `@paidia/protocol` and `@paidia/worker` as
packages of their own; the old names `paidia/protocol` and `/worker`,
`packages.npm-workers` and `lib.npmWorkersOverrides` are re-exports the framework removes.
Every worker imports the scoped names (the framework's `docs/migrating.md` has the `sed`), so
nothing a package builds imports the framework's whole package.

- **Three links in each lock.** The root and `site/` list `@paidia/protocol`,
  `@paidia/worker` and `paidia` as `file:` entries
  (`.paidia-protocol`, `.paidia-worker`, `.paidia`, git-ignored).
- **`packages.node-modules-workers`** is built with `lib.npmWorkerOverrides` (the scoped packages
  alone) from a lock without `paidia` and the packages only it needs
  (`modules/node-modules.nix`, `without`): a `file:` entry nothing overrides cannot be
  installed, and a package kept only for the full one would move every worker's derivation when
  its version moved. `packages.node-modules` keeps `lib.npmOverrides`.
- **Checks and tests** still import `paidia/conformance` and `/highlight`, and run in the
  full `node_modules` (`full = true`).

**Amended 2026-12-17 (L18).** The third link is `@paidia/core` (`.paidia-core`; `site/` also has
`@paidia/astro`), and the workers' lock drops every `@paidia/*` package but the protocol and the
worker library.

### L11. The framework's name is Paidia (2026-12-05)

The framework's D104 applies here: every name it renames is renamed in this repository, and
none of the old ones is kept. What changed here:

- **The flake input** is `paidia` (`github:paidia-dev/paidia`), locked to the framework's
  `c8ac038` then (L12 moves it); `follows` and `inputs.paidia` in the modules say so. A consuming flake that imports
  this one names it `languages`, and its options are `perSystem.paidia.*`.
- **The npm packages** are `paidia`, `@paidia/protocol` and `@paidia/worker`; the links are
  `.paidia`, `.paidia-protocol` and `.paidia-worker`; the command is `paidia`; the elements are
  `<paidia-playground>`, `<paidia-output>` and `<paidia-items>`; the harness page loads
  `element/define.js`; a language's npm package is `@paidia/lang-<id>` by default.
- **The Cachix cache** is `paidia` (organisation `paidia-dev`, key in the README); the cache
  `playgroundkit` is deleted. `cache-push` pushes to `paidia` and the hook tests name it. The new
  cache starts empty, so the first build of every language is local.
- **Kept**, as D104 keeps them: `packages.playgrounds`, `checks.playgrounds*`,
  `lib.mkPlaygrounds`, `PLAYGROUNDS_DIR`, `PLAYGROUND_PACKAGES`, `modules/dev/playgrounds.nix`.
- **Marks and site.** `docs/logo/languages*.svg` come from the framework's `make.py --all`; the
  demo site is titled Paidia.
- **Lock move.** Every language package rebuilds, as the framework's D84 says (the protocol
  layer changed), and the cache is empty (above).
- **Warm-up.** The host's language-server session waits one second for a document's diagnostics
  (framework D85), which the first check of Koka, Effekt and Rust exceeded. Rust and Effekt
  analyse a document of their own at start; Koka's worker answers `initialize` once its server
  has published diagnostics for an erroneous document of its own (at most 10 s).

**Amended 2026-12-17 (L18).** The npm packages are `@paidia/core`, `@paidia/protocol` and
`@paidia/worker` (`site/` also `@paidia/astro`); the links are `.paidia-<name>`.

### L12. The lock moves to framework 1a0320c; the code is MIT OR Apache-2.0 (2026-12-05)

- **Lock.** `paidia` is locked to the framework's `1a0320c`. It brings the translation rework
  (D103), sandbox levels (D105), the toolbar indicator (D106), the Vue, Svelte and Angular
  wrappers, cells, the remote's page side, and removes the compatibility shims (D78 amended;
  `docs/migrating.md`). What this repository used stays: `paidia/core`, the engine arguments
  `modules` and `packages`, `{ output: items }` in `<template data-outputs>`. Run's label is
  "Run (2 kB)" without the language name (D106), so the site test reads that.
- **Licence.** This repository's own code is MIT OR Apache-2.0 (the author, 2026-12-05; the
  framework's D73 amended): sites bundle a language package as they bundle the framework.
  `LICENSE-MIT` and `LICENSE-APACHE` replace `LICENSE`. A package's `license` reads
  `(MIT OR Apache-2.0) AND <its toolchain's licences>`; each bundled toolchain keeps its own
  (SOSML stays GPL-3.0-only, as part of the bundle). No own file was derived from copyleft code:
  the one derived file, `languages/gleam/compiler/src/filesystem.rs`, is Gleam's (Apache-2.0)
  and says so in its header. The patches of toolchain sources (js_of_ocaml's and
  wasm_of_ocaml's runtimes, Koka, rust-analyzer's `paths`) keep their projects' licences, noted
  in `REUSE.toml`.
- **Check.** `remote-sources` counts `logic` as a language name only when quoted: the
  framework's remote comments use the word as English.

### L13. The lock moves to framework e0fb7d8 (2026-12-06)

- **Lock.** `paidia` is locked to the framework's `e0fb7d8` (wave 1 of its modular work:
  D111 to D116). Two imports moved: `Launcher` is `paidia/conformance`'s (D111), `Highlighter`
  and `Grammar` are `paidia/highlight`'s (D112). Nothing here imports `paidia/core` now. No
  package, page or test used a removed name (`configure({ lsp })`, `by: "reader"`, package
  renderers, `highlighterOf`).
- **Roles.** Every package that has a worker outside the `outputs` role passes the kit's
  check 8 (`outputs alone`, D113); a package with one worker is not asked. Run's label counts
  the `outputs` role, each file once (`variants[].roles.outputs`), so a package whose
  workers shared files shows about half of what it did: Agda 57.5 MB to 28.8 MB, JavaScript
  and TypeScript 2.4 MB to 1.2 MB, Koka 6.1 MB to 2.7 MB (its compiler alone), Prolog 3.9 MB to
  1.9 MB, OCaml 4.9 MB to 1.9 MB (wasm), OxCaml 6.7 MB to 2.6 MB, Python 11.0 MB to 5.5 MB.
  Single-worker packages are unchanged.
- **Warm-up.** Rust's session check (the one-second wait, L11) can still miss under load
  (four checks at once); it passes alone. **Amended 2026-12-26:** the kit now waits for the first
  diagnostics as long as for any answer, and 30 runs beside a starving load passed.

### L14. The lock moves to framework 47c68b4 (2026-12-06)

- **Lock.** `paidia` is locked to the framework's `47c68b4` (its D117 to D129: the model and its
  features, the element's `value`, `configure({ defaults })`, `editor="plain"`, `autorun`, plain
  DOM views, `paidia/solid` as a generated wrapper). No package, page or test used a removed
  name except `site/src/layouts/Page.astro`, which imported `paidia/solid/playground.css`
  (gone: the element adopts its own sheet). The page links `paidia/static.css` instead, which
  draws the static view of a playground that has not mounted yet (without it, a `<pre>` pushed a
  phone's page sideways). The site looks as it did.
- **Compiled grammars (D121).** `cp.mkLanguage` takes `nodeModules` to compile each grammar.
  `modules/flake-module.nix` passes `packages.node-modules-workers` once, in `cp`. That
  `node_modules` now holds Shiki's `core`, `engine-javascript` and `primitive` (devDependencies
  of `package.json`, at the version the framework's lock has), so the framework's UI still does
  not enter a package's derivation (L9). Compiled: agda, calculus, effekt, gleam, lambda,
  linear-logic, logic, lua, modal-logic, ocaml, oxcaml, prolog, rocq, rust, scheme, sml, sql.
  Shipped as source, with the translator's note in the build log: haskell, javascript,
  typescript, python and typst (a `\G` inside an alternative, or a lookbehind construct the
  compiler cannot make data) and koka (`[^]\s+`, an unclosed class to the translator).
- **Browser checks.** `makeFontsConf` alone maps no generic family, so WebKit gave text no
  height; `modules/dev/e2e.nix` writes a `fonts.conf` that includes fontconfig's `conf.d` plus
  DejaVu, as the framework's does.
- **Run's label** is unchanged for every language (the same sizes as under L13).
- **Fixed in the framework, found here.** `paidia-items` ran the first action of an item with
  the button's id, so every rule button of the logic package (all `apply`, differing in `args`)
  applied the first: a button now sends its own `args`, by its index in the item
  (`tests/logic-chat.spec.ts` passed; since L94 the framework's `tests/chat.spec.ts` alone asks it). The kit's compiled-grammar check read up to 5 MB of a
  package's files and failed once under load; it now holds its sample limit and sets no
  tokenizer time limit.
- **Koka's grammar** has `[^]` in a pattern, invalid in Oniguruma too (`]` first in a class is
  a literal), so the translator is right; the upstream grammar stays as it is.

**Amended 2026-12-25 (L73).** JavaScript, TypeScript and Python are compiled too.

### L15. The lock moves to the framework's third wave (2026-12-07)

- **Lock.** `paidia` moves to the framework's change `xqvlpqwy` (commit `2e29ede`: D90, D91,
  D94, D122, D124, D128, D130, the fix-ups of wave 3, and the static view's height against the
  mounted one). It was built and tested through an input override while the commit was unpushed;
  `flake.lock` moved to `github:paidia-dev/paidia/2e29eded50ce97932e05040cc16f6492c05617a1` in
  one commit after the framework's push. Nothing here used a changed name: every package, kit
  run and page worked.
- **`takes` (D91).** An output that reads input declares `takes`; the page asks for the fields
  with `inputs`. The kit only proves a worker accepts `stdin` and `argv`, so each language that
  declares them has `languages/<id>/input.check.ts` and `checks.<id>-input`: a program reads a
  line and an argument, and the next run does not see them.

  | Language | `takes` | How the program reads them, or what is missing |
  |---|---|---|
  | ARM assembly | `stdin` | Linux's `read`, a line, and `mrs x0, console`, a key; the program asks while it runs (L51) |
  | RISC-V assembly, MIPS assembly | `stdin`, `argv` | system calls that read a line, a number, a character or bytes, which ask while the program runs; the number of arguments in `a0` (`$a0`) and the address of the list of them in `a1` (`$a1`) (L49) |
  | Python | `stdin`, `argv` | `sys.stdin` (`input()`), which asks while the program runs where the browser has JSPI (L73); `sys.argv` after `main.py` |
  | Lua | `stdin`, `argv` | `io.read`, `io.lines`, `io.stdin`; `arg[1]` on (`...` of the chunk stays empty) |
  | Ruby (L33) | `stdin`, `argv` | `gets`, `ARGF` and `$stdin`, which ask while the program runs where the browser has JSPI (L90); `ARGV` |
  | PHP (L36) | `stdin`, `argv` | `STDIN` and `php://stdin` (`fgets`, `fscanf`, `readline`); `$argv[1]` on |
  | Erlang | `stdin`, `argv` | `io:get_line`, `io:fread` and `io:read`, which ask while the program runs (L90); the argument of `main/1`, as `escript` gives it (L45) |
  | Elixir | `stdin`, `argv` | `IO.gets`, `IO.stream`, which ask while the program runs (L90); `System.argv/0`, as for `elixir main.exs` (L45) |
  | Scheme | `stdin`, `argv` | the current input port, `(command-line)` after `main.scm`, set by the driver (`i` and `v` requests) |
  | Common Lisp (L59) | `stdin`, `argv` | the standard input (`read-line`, `read`), which asks while the program runs; `ext:*unprocessed-ecl-command-args*` after `main.lisp` |
  | Prolog | `stdin`, `argv` | `user_input` reads a file of the instance's file system; the flag `argv` is `swipl` and then the arguments |
  | Elpi | `stdin`, `argv` | `std_in`; `main` with the arguments as a list of strings (L56) |
  | Java | `stdin`, `argv` | `Scanner`, `IO.readln`, `System.in`, which also ask during the run; `main`'s `String[]` (L38) |
  | OCaml, OxCaml | `stdin`, `argv` | `read_line` and the rest of `stdin`; `Sys.argv` after `main.ml` (L90) |
  | JavaScript, TypeScript | `stdin`, `argv` | `prompt`, which gives the next line; `process.argv` from the third on, as in Node.js (L90) |
  | Koka | `stdin` | `readline` of `std/os/readline`, which `_koka/library.patch` lets ask `prompt`; the library reads arguments only from the `process` of Node.js |
  | Effekt, Gleam | none | the program runs as generated JavaScript: each needs a shim for its own standard input and arguments (Gleam's stdlib has none) |
  | Haskell | `stdin`, `argv` | `getLine`, `getContents`, `interact`; `getArgs` (L90) |
  | Standard ML | `stdin` | `TextIO.stdIn` (`inputLine`, `inputAll`, `input1`), which this package adds to SOSML; there is no `CommandLine` for arguments |
  | Scala | `argv` | the parameters of a `@main` method, or `main`'s `Array[String]` (L83). Standard input: the fork's run replays the program from its start with each new line, and echoes the line into the output: not a terminal |
  | Typst | none | a document compiler; `sys.inputs` could take `argv` as `key=value` words |
  | WebAssembly | `argv` | a call of an exported function: `fib 10` (L35) |
  | Idris 2 | `stdin`, `argv` | `getLine`, `getChar`, `fRead stdin`; `getArgs`, after the program's name (L58) |
  | jq | `stdin`, `argv` | the JSON it reads; its own options, such as `-r` or `--arg name value` (L35) |
  | Forth | `stdin` | `KEY` a character, `ACCEPT` a line (L35); Forth has no arguments |
  | x86-64 assembly | `stdin`, `argv` | Linux's `read`; the arguments on the stack, `[rsp + 8]` on; without input the program asks for each line (L50) |
  | SQL, Rocq, Agda, Abella, Rust, the logics | none | a script, a checker or a proof assistant takes neither |

  Each declared language has an example `input.<ext>` with a default for an empty input, so the
  kit runs it as it is; the site shows `inputs` on that example only.

  **Amended 2026-12-26.** The manifest entry of an example whose program reads an input or arguments
  names them: `stdin`, a file of the package, and `argv`, a list. The kit runs the example with them, and
  its expected files are what it prints then. The site fills both fields in, and shows `inputs` on the
  examples that name one. The menu of examples fills in `stdin` alone, and leaves out an example that
  names `argv` (the framework's D236). So a program that reads both names `stdin` alone where it says
  something sensible without arguments, and stays in the menu; a check of the language gives it
  arguments. Those of clingo, jq, MiniZinc, Nix and WebAssembly are about their arguments: they name them,
  and are not in the menu.
- **The site.** The pages end their static `<pre>` with a line feed, as the framework's now do.
  `format` and `rename` are drawn only when a package's server offers them, and none does
  (read from each server's `initialize` answer); Koka and Rocq offer `code-actions`, so their
  pages name it in `toolbar`. A control is drawn disabled until the server has started, so a
  page names only what a server offers (`SERVER_REQUESTS` in `site/src/lib/playgrounds.ts`).
- **Trusted Types (D122).** The site's page policy carries `require-trusted-types-for 'script'`
  and `trusted-types paidia paidia-loader`, which `paidia headers --trusted-types` prints (the
  site's `_headers` is written by hand, with the integration appending the frames' rules). The
  frames are served, not inline. `tests/serve.ts` (`docs`) serves the site under the same
  enforcement, and `tests/site.spec.ts` fails on a policy violation in the home page's run,
  every language page and the input example, in three browsers.
- **Tests that start the framework.** `e2e` and its dev-shell command build `.#e2e-playgrounds`,
  `.#test-harness` and `.#site` from the lock: with an input override, set `PLAYGROUNDS_DIR`,
  `E2E_HARNESS` and `E2E_DOCS` from builds that carry the override first.

### L16. The lock moves to framework b6875bd (2026-12-07)

- **Lock.** `paidia` moves to the framework's change `uvuzprrl` (commit `b6875bd`), the later
  rounds of its fix-up 8, with no API change: the static view's tab row and output pane follow
  the loaded view's tokens (D80), the static code and the editor agree for any
  `--pg-line-height`, and the shipped sheets (`playground.css`, `static.css`, the ones the elements
  embed) are minified with esbuild at build (D130, amended). The npm package's dependencies are
  unchanged, so `package-lock.json` stays. Nothing here needed a change: every package, kit run,
  check and browser test passed as it was.

### L17. The languages on the framework's line toward 1.0 (2026-12-16)

- **Lock.** `paidia` moves to the framework's change `zxvlllmx` (commit `f3d0386`): its D131 to
  D147 (the data layer, the methods' table, the npm package in two trees, the model by concern,
  the element's small surface, a decision a file, sessions and input during a run, a worker's
  restarts paused). It was
  built and tested through `--override-input paidia` while the commit was unpushed;
  `flake.lock` moves in one commit after the framework's push, as under L15.
- **Paths of the npm package (D135).** Its scripts moved under `dist/`, and a file path into the
  package is no interface. `tests/serve.ts` starts the browser tests' three servers with
  `startTestServer` of `paidia/testing` (it replaces `tests/serve-docs.ts` and the path to
  `testing/serve.js`); OCaml's exercise check runs the command `paidia exercises`.
- **Names.** Nothing else here used a name the framework renamed or removed since `b6875bd`
  (its `docs/migrating.md`): the workers import from `@paidia/protocol` only names it keeps,
  the checks' names of `paidia/conformance` stayed, the browser tests drive the harness and the
  element's `run()`, the site loads the elements once (a script tag) and imports only
  `paidia/static.css`. No package declares `session` (three do since L66) or `input`; the logic
  packages' sessions keep `release.refs`.
- **npm locks.** Both locks name the npm packages the line builds: the three `file:` entries
  were written again (`docs/guide.md`), so the stale entry whose command pointed at
  `build/cli.js` is gone and `node_modules/.bin/paidia` is back. Biome skips all six links.
- **Dependencies** (2026-12-16, within `.npmrc`'s gate). Moved: Shiki 4.6.1 (the framework's
  version), `@types/node` 24.19.5, sql.js 1.17.0 (still SQLite 3.54.1), Vite 8.4.4, Vitest
  5.1.2, Astro 7.5.2 (the site), and every other locked package to the newest release its range
  takes; no direct dependency changed its major version, and every licence is on AGENTS.md's
  list. Held (superseded by L24): TypeScript 6.0.3 (7.0 has no browser build, which the JavaScript and TypeScript
  packages bundle; the framework's D21), `@types/node` 24 (Node.js 24 runs everything here),
  `@playwright/test` 1.64.1 (it must equal nixpkgs' `playwright-driver`).
- **Compiled grammars (D121)**, the same before and after the framework's highlighter work of
  this line (`d7879a3`, then `f3d0386`), and as under L14: agda, calculus, effekt, gleam, lambda,
  linear-logic, logic, lua, modal-logic, ocaml, oxcaml, prolog, rocq, rust, scheme, sml, sql.
  Shipped as source, each with its reason in the build log: haskell, javascript, typescript,
  python and typst (a pattern that needs the translator's own `RegExp`, a `\G` inside an
  alternative say, which is not data; the framework's emulated `RegExp` that would carry
  Haskell's was not built), koka (`[^]`, an unclosed class, L14).
- **Input during a run.** Python, Lua, Prolog and Scheme keep their input up front: the fields of
  the framework's D91, filled before Run. Input while a program runs (its D97, `ctx.input()`)
  needs a runtime that pauses the program while it waits for a line; in a worker without
  `SharedArrayBuffer` (D7) that is JSPI, or a runtime that can return to the event loop by itself.
  Each language takes it up on its own when its runtime can; Go's does (L37), Java's (L38), and ARM
  assembly's (L51), whose simulator is JavaScript and stops at the read.
- **Flake inputs** (2026-12-17), each in its own commit, each kept after the full check passed
  with it against the framework's line:

  | Input | From | To |
  |---|---|---|
  | `nixpkgs` (both locks) | `d947996` (2026-11-29) | `0826434` (2026-12-15), after the framework's line's `898d20e` |
  | `flake-parts` (both locks) | `ea2630b` | `63bf28d` (2026-12-01) |
  | `treefmt-nix` | `36bb248` | `a6b1779` (2026-12-07) |
  | `rust-overlay` | `b444040` | `5c68049` (2026-12-16) |
  | `crane` | `95e62de` | `d998cec` (2026-12-16) |

  `import-tree` and `devshell` were at their heads. Pinned by their URLs, so not moved: `koka-dev`,
  `ghc-wasm-meta`, `opam-nix`, `opam-repository`, `oxcaml-opam-repository` (moving one is a
  decision: the toolchain builds again, `nix/inputs/flake.nix`) and `deduxit`, at its release
  tag. Playwright's driver stays 1.64.1 and Node.js 24.22.3.

**Amended 2026-12-27.** Node.js 26 runs the builds, the checks and the release, as in the framework, and `@types/node`
is 26. nixpkgs is of 2026-12-26 (`dc6ea02`), `crane` of 2026-12-18 and `rust-overlay` of 2026-12-27; the other inputs
were at their heads. Of those pinned by their URLs, Koka, opam-nix, the opam repository and AtomVM moved, each with
its language. `ghc-wasm-meta` stays where Koka's own workflow has it, and Popcorn at its newest release.

### L18. The framework's npm packages are scoped (2026-12-17)

The framework publishes `@paidia/core` and one package per framework beside `@paidia/protocol`
and `@paidia/worker` (its D148: npm refused the unscoped name `paidia`). Every name here moved,
as its D148 and D72 list them; no old name is kept.

- **Imports.** The checks import `@paidia/core/conformance` and `/highlight`, `tests/serve.ts`
  `@paidia/core/testing`; the site imports `@paidia/core/highlight` and `/static.css`, and its
  integration from `@paidia/astro`. The workers still import `@paidia/protocol` and
  `@paidia/worker` alone.
- **Links and locks.** The root's lock names `@paidia/core` (`file:.paidia-core`, from
  `packages.npm-core`) beside the two scoped packages; `site/`'s also `@paidia/astro`
  (`file:.paidia-astro`). Both were written by the framework's procedure (`docs/guide.md`), and
  only the framework's entries changed. Git, Biome, TypeScript and treefmt skip `.paidia-*`.
- **The workers' lock** (`modules/node-modules.nix`, `without`) drops every `@paidia/*` package
  of `package.json` but the protocol and the worker library: `lib.npmWorkerOverrides` installs
  those two alone (the framework's D77). `packages.node-modules-workers` kept its derivation path.
- **Every language package moved its derivation path**, though its inputs from the framework
  did not: `package.json`, `package-lock.json` and `tsconfig.json` are in every npm task's sources
  (`fileSets.sources`), and all three changed. The cache takes them again at the next push (L7).
- **Lock.** Built and tested through `--override-input paidia` against the framework's commit
  `7cd5eec` (its release candidate) while it was unpushed; `flake.lock` moves to it in one commit
  after the framework's push, as under L15.

### L19. Every dependency moved; the checks on startPackage (2026-12-17)

- **Lock.** `paidia` moves to the framework's `6101646` (its D155: the conformance subpath under
  semver; its dependencies moved), nixpkgs to `1e69be93f906` in both locks, rust-overlay to
  `d7247da5`; the other inputs were current.
- **npm.** Both locks take their newest within the age gate; `@playwright/test` is 1.65.2,
  nixpkgs' playwright-driver. Two majors are kept (superseded by L24): TypeScript 6, since the TypeScript package
  runs TypeScript's JavaScript language service in the browser and TypeScript 7, the native
  compiler, ships none; and `@types/node` 24, the runtime's major.
- **Crates.** The Cargo locks of Typst, the Rust analysis and Gleam stay: each holds the crates of
  the toolchain release its module pins (Typst 0.15.1, the newest; rust-analyzer's crates 0.0.358,
  where 0.0.372 was out (0.0.373 since L82); Gleam 1.19.2's own lock). A new release is a move of that language, with its
  checks, not of its dependencies.
- **Checks (the framework's D155).** `@paidia/core/conformance` no longer exports `Client`,
  `Router` or `startNodeWorker`: each language's own check starts its package with
  `startPackage` (by role and variant) and reads what `produce`, `diagnostics` and `request`
  give. The OCaml limits check drives the package's own engine, whose per-step limit and restart
  are a page's, and reads a timeout as `PlaygroundError` `timeout`. `tests/harness.d.ts` takes
  `Engine` from `@paidia/core/testing/node`.

### L20. Three more licences for bundled toolchains (2026-12-18)

A bundled toolchain shipped unmodified, as its own package, may also be under PHP-3.01 (PHP up
to 8.5; from 8.6 it is BSD-3-Clause, L36), GPL-2.0-only WITH Classpath-exception-2.0
(OpenJDK's `javac`) or EPL-1.0/EPL-2.0 (Clojure, ClojureScript and their interpreters). The
package's `license` reads `(MIT OR Apache-2.0) AND <the toolchain's>`, as for any toolchain.

- **Why these are safe here.** Each is the language's own toolchain, never linked with this
  repository's code or another package's: GPL-2.0-only's and EPL's incompatibility with GPL-3.0
  applies only to one combined program, and each package is its own. The Classpath exception keeps
  a reader's compiled program free of the GPL. EPL's copyleft covers only Clojure's own files,
  which ship unchanged. PHP-3.01 is permissive; its naming clause concerns a renamed derived
  product, not a redistribution of the unmodified interpreter.
- **Source.** Nix builds each toolchain from its source, so the source the GPL asks for is the
  derivation's.
- **Not covered.** A patched toolchain, or one linked into another package: ask first, as before.
  Allowed since, case by case: OpenJDK's `java.base` classes, unmodified, as the Scala
  compiler's class path (L30, the author, 2026-12-19).

Decided by the author, 2026-12-18.

### L21. Rocq steps; Rocq and Agda show goals with tags (2026-12-18)

The framework's D95 lets a package check its document in steps, say what it still checks, and
show the goals of a proof as their own kind, each name in them a tag whose detail the worker
gives. Rocq takes all of it; Agda takes the goals and the detail.

- **Rocq.** Its variant declares `checking`, `inspect`, `steps` and `viewRange`, and the
  worker names the three of its side at `initialize`.
  - `playground/step` moves by the sentences of coq-lsp's `coq/getDocument`: `next` to the
    end of the first sentence after `from`, `previous` to the last before it, a place to the
    last at or before it, once coq-lsp has checked that far. The worker keeps no stepping
    state.
  - `playground/checking` is coq-lsp's `$/coq/fileProgress` (its ranges, joined and capped at
    `MAX_CHECKING_RANGES`), and none left once `$/coq/serverStatus` says idle; only for the
    host's documents, never a hidden copy. `playground/viewRange` is coq-lsp's own
    `coq/viewRange`.
  - The goals ask `proof/goals` with `pp_format: "Pp"` when the host's `kinds` list the goals
    kind; the printer tree is flattened to one line (a break is its spaces), each span Rocq's
    printer tags `constr.variable` or `constr.reference` a tag, its id `<goal>.<n>:<name>`,
    the item's id `goals@<line>:<character>`, where they were asked. Any other host gets the
    text as before (`"Str"`). The goals output follows the cursor (`follow: "cursor"`), and
    the steps hold it where the reader stepped to.
  - The goals at a place are those after the last sentence that begins before it (2026-12-29), as Abella's are. At
    the start of a text no proof is open, as before the first step; a cursor right before a sentence shows
    the goals before it, as Lean's does, and one in it or right behind it those after it. coq-lsp counts a
    sentence that begins at the place too, but only once it is checked, and it answers as soon as it has
    checked up to the place. So where a sentence begins at the end of the one before (`-simpl.`), or at the start
    of the text, its answer depended on how fast the check was. There the worker asks for the goals before that
    sentence (`mode: "Prev"`), and leaves out what the sentence says.
  - `playground/inspect` reads the ids: a hypothesis of that goal is shown as the goal holds
    it; any other name as `About` prints it, in a hidden copy of the document up to the last
    sentence that ends where the goals were asked, with coq-lsp's `textDocument/definition`
    of the name when it is a place in that copy before the `About` line (a library's file
    gives none). Where `About` knows no such object, the goal binds the name, and the detail says so
    (2026-12-31). Only a qualified identifier goes into `About`: a tag's id is the page's to
    send. A tag of goals asked before a restart answers as any other.
  - The printer tree is flattened as Rocq's `Pp.pp_with` prints it, every constructor of
    serlib's `Ser_pp` (`Pp_sized_string` its string, `Pp_comment` its strings).
- **Agda.** The `check` worker's goals are the goals kind, one item a goal (`goal-<id>`),
  after a line that names the hole and its line: the context's names in scope over the
  goal's type, each name in a type a tag (`<n>:<name>`; reserved words, symbols, sorts and
  numerals are none). A goal stands there once: as a problem only the check and the language server give it (2026-12-31). `playground/inspect` runs Agda once more: `Cmd_infer` and
  `Cmd_why_in_scope` in the goal's context, the name alone, else as an operator (`+` as
  `_+_`, `+_`, `_+`); the detail is the type and Agda's reason, and `definition` the place
  the reason names in the document. Agda's worker gives the goals kind whatever the host's
  `kinds`: `serve()` tells it none (a framework gap; every host the framework builds lists
  every kind).
- **Agda does not step.** Agda checks a module whole and reports nothing while it checks (one
  run per request, the framework's D30): it names neither `steps` nor `checking`.
- **Both.** A goals item stays within the kind's limits whatever the prover prints: the texts
  stay, the tags past `MAX_TAGS` are left out, and the goals and hypotheses past theirs are
  counted in a following line of text. The protocol's public names hold `MAX_TAGS` but not
  the kind's name; its other limits each package took from the published schema until the
  framework named them (`MAX_GOALS` and the others, L31). `inspect` checks again text the worker
  already holds (Rocq a copy of the prefix, Agda the module), never new text.
- **Not taken.** A worker's `snapshots` is reserved in the framework's protocol and carried by
  no method yet; Haskell takes it when it is.

Facts relied on (2026-12-18, coq-lsp 0.2.4 as bundled, run under Node through the package):
`proof/goals` takes `pp_format` `"Pp"` or `"Str"` (`"Box"` is read as `"Str"`); in `"Pp"` the hypotheses' names stay strings; `proof/goals`
with a `command` runs it but returns none of its messages, hence the hidden copy, which checks
in about 0.1 s for the examples; `coq/getDocument` gives each sentence's range and whether all
were checked, the last an empty range at the end. Agda 2.8.0's `Cmd_why_in_scope` answers
`WhyInScope` with a message that names the binding site as `<file>:<line>.<col>-<col>`.

Checked by the unit tests (the limits, each printer constructor, where a definition may
lie, the operators asked), `rocq-conformance` (the kit's stepping section: steps, checking, the lines in view;
its tag check finds no tagged item on the first example), `agda-examples` (a goal's tags and a
name's detail), and the specs: Rocq steps on, back and by key, draws the bar of what it still
checks, and gives a tag's detail in three browsers; Agda gives a hole's goal with tags.

### L22. SQL on SQLite's own WebAssembly build (2026-12-18)

The SQL package runs SQLite 3.55.0, the newest release, as the SQLite project builds it for the
web: the "vanilla" build of `ext/wasm` (`sqlite3.js` and `sqlite3.wasm`), made in Nix from
SQLite's source tree by its own makefile. It replaces sql.js, D42's engine; the package's shape
(two workers, the `run` and `schema` outputs, the scratch database) stays, and the examples
print the same.

- **Why.** It is SQLite's supported route, kept current by the SQLite project, and its build is
  full-featured where sql.js's has FTS3 and math alone: FTS5, R-tree, `percentile`, `dbstat`,
  the `bytecode` and `stmt` virtual tables, sessions. Integers are BigInt beyond 2^53, so a
  table shows them exactly, as their digits; sql.js gave a rounded double.
- **From source, not npm.** The npm distribution, `@sqlite.org/sqlite-wasm`, ships only ES
  modules that find their wasm with `import.meta.url`; a frame's worker is classic (a module
  worker from a `blob:` URL does not start in Chromium's opaque origin). The vanilla build is
  the classic script SQLite documents for `importScripts`.
- **The build.**
  - `-Oz`, `wasm-strip` and `wasm-opt` (nixpkgs' binaryen), as SQLite's downloads. `omit-api`
    leaves out OPFS, kvvfs and Worker1: no storage outlives a run, and the workers call SQLite
    directly.
  - `ext/wasm/config.make` is made from its template with the tools' paths, in place of
    configure's search for an Emscripten SDK, which nixpkgs' Emscripten is not laid out as.
  - The workers' build minifies `sqlite3.js` with Vite's minifier, licence comments kept: 42 kB
    with brotli, from 138 kB. It stays a classic script, loaded once for both workers.
- **The unit tests** run on the npm distribution of the same version (Node's entry), whose
  types the workers use. Evaluating `modules/languages/sql.nix` fails if the versions differ.
- **The C API for statements.** The object API's `prepare` gives neither a statement's tail
  nor the error's place. The workers prepare with `sqlite3_prepare_v3` on the script's UTF-8
  copy in the module's memory and read SQLite's tail; values come from `sqlite3_column_js`, and a
  REAL's text from `sqlite3_column_text`, since JavaScript writes 3.0 as 3.
  An error is drawn at the token `sqlite3_error_offset` names, its byte offset counted back
  into the text's UTF-16 indexes. An error without an offset (`no such table`, a run-time
  error) is placed by the name in its message.
- **Kept.** One worker for the editor and one for runs; no threads (SQLite's only parallelism
  is the sorter's helper threads, which a playground would not notice); no persistence, and
  ATTACH and VACUUM INTO refused, since the build's memory file system lives as long as the
  worker. Size: 0.44 MB with brotli; sql.js's package was 0.34 MB.
- **What the reader gets of the extensions.** Completion offers `fts5`, `rtree`, FTS5's
  `bm25`, `highlight` and `snippet`, and the percentile functions; an example, "Full-text
  search", whose table its check compares too (`expected`); the schema output leaves
  out the shadow tables a virtual table keeps its data in (`pragma_table_list`'s `shadow`).

### L23. Lean 4, native on a remote first (2026-12-18)

The package `lean` is Lean 4.37.1 (the newest release, rule 6: checked 2026-12-18 against
Lean's releases, where 4.38.0-rc1 is a pre-release), nixpkgs' `lean4`. It runs only as an engine on a
remote the site operates (the framework's D71, D99): `engines.lean`, `packages.lean`. It is not
in `packageIds`: it has no browser variant and no page on the site. Its browser spec runs it
through a remote (L46).

- **Variants by requirement**, each a later variant of the same worker:
  - **R1, now:** Lean's own server, native, in the remote's jail.
  - **R2:** Lean's file worker built by Emscripten with `-pthread` and 32-bit `.olean` files.
    It waits for the framework's threaded variants. Its two toolchains are built
    (`_lean/wasm.nix`; the changes to upstream's build are listed in its header):
    `packages.lean-i686`, Lean for i686 with its library as 32-bit `.olean` files, and
    `packages.lean-wasm`, Lean's own Emscripten build, as stage 1 on it.
    Measured 2026-12-18 under Node 24, with Lean's Node driver, on a loaded machine:
    - `lean.wasm` is 140 MB (11 MB in brotli at level 11, 22 MB in gzip); `lean.js` is
      0.6 MB (0.1 MB in brotli).
    - The library a reader fetches is the `.olean` files with their server and private
      parts and the `.ir` files: Init 296 MB (103 MB in zstd), Std 242 MB (78 MB), Lean
      977 MB (270 MB). The `.olean` files alone are 74, 81 and 101 MB.
    - `--version` takes 3.5 s (compiling the module); a file importing nothing, 6 s;
      Init, 51 to 67 s; Std, 72 to 99 s. Native i686 Lean takes 0.06 s, 0.5 s and 2.3 s.
      Of Init's time, the import is 28 to 36 s and running its initializers 21 to 25 s:
      Lean runs them in its interpreter, finding none of the native ones (2 ms natively).
    - Peak memory (RSS, every Worker) is 2.1 GB with no import and 2.4 to 6.1 GB with
      the examples.
    - Every example's output equals native Lean's.
    - `check` evaluates the two packages but never builds them, so a lock update can break
      them unnoticed: R2 starts by rebuilding them.
    - R2 is gated on Lean finding its native initializers in the wasm build. Until then a
      reader waits 51 to 99 s for an import, with 2.4 to 6.1 GB of memory.
  - **R3:** one thread on JSPI, the only route to a host without headers. A spike after R2.
  - Why remote first: every browser build of Lean needs threads (the framework's D21), and R1
    needs nothing the framework lacks. It is also the oracle the browser variants are held to.
- **The server is started as Lean's editors start it.** That is `lake serve` in a Lake
  workspace (`_lean/workspace.nix`), as vscode-lean4 and lean4web do. The workspace requires
  nothing yet. It is read-only in the store, and the reader's documents live beside it, in the
  jail's working directory.
- **One adapter in TypeScript** (`languages/lean/adapter.ts`) between the host and the server.
  It imports nothing of Node, so a browser build gives it the server's streams unchanged.
  - LSP passes through, with URIs rewritten both ways. A place outside the documents is
    `playground://outside/`.
  - `$/lean/fileProgress` becomes `playground/checking` for a host that names the feature.
    The manifest declares `checking` and `inspect` in the worker's `remote.features` (L32),
    so a page names `checking` from the start.
  - Lean reports its diagnostics as it goes. For a host that did not name `checking`, an empty
    list published while Lean still checks that version waits for the end of the check.
  - Lean's RPC is used as its infoview uses it. There is one session per document, kept alive
    every 10 seconds and connected again on `RpcNeedsReconnect`.
  - The goals are `getInteractiveGoals` and `getInteractiveTermGoal` as the goals kind, each
    tagged subexpression a tag and each case its name (L46). A host without the kind gets
    `$/lean/plainGoal`'s text.
  - A goals item carries a `ref`. Lean's references in it are kept until the host releases the
    item (at most 64 items), then released with `$/lean/rpc/release`.
  - `inspect` gives a tag's `infoToInteractive` (the expression, its type, its docstring) and
    `getGoToLocation` when the document holds the definition. A tag whose session Lean forgot
    is found by asking for the goals again.
- **Run** gives the messages of the checked document: `#eval` output as text, errors and
  warnings as diagnostics. A document that defines `main` (outside a namespace), or a run with
  tests, is checked again as a hidden copy with a `#eval` after it. That `#eval` sets
  `IO.setStdin` to the input, calls `main` with the arguments, and fails on a non-zero exit
  code. A document with errors is not run. **Amended 2026-12-25 (L85):** a copy is checked only for the
  tests, and `main` runs in a process of its own. **Amended 2026-12-26 (L92):** Run takes no tests; the output `check`
  has them.
- **The jail.** The limits are 2048 MiB of memory and 1200 CPU seconds, with
  `LEAN_NUM_THREADS=2`. Measured with three documents open: about 11 threads and 100 to 180 MiB
  (PSS) per document, over a base of 14 threads and 470 MiB. The session may have 330 processes and
  threads (`pids`), twice the most that ten documents and a run took (165); `lean-examples` fails above
  three quarters.
  `TZ` names a zone file, because the server's log stamps local time and a jail has no
  `/etc/localtime`.
- **Libraries.** Init, Std and Lean are the toolchain's. A site adds others with `libraries` (L62).
  They are remote-only. Batteries is 94 MB plus most of `Lean`. The
  closure of `Mathlib.Data.Real.Basic` is 352 MB. All of Mathlib is 5.4 GB plus the core, and a
  full Mathlib build takes hours, so it is a site's own build, never the cache's (L7).
- **Licences.** Lean, its libraries and the grammar (vscode-lean4's `lean4.json`, by way of
  Shiki) are Apache-2.0, and so is leantar beside it. CaDiCaL, which Lean links, is MIT; GMP is LGPL-3.0-or-later. The jail also
  holds the C compiler that `lake` names, with GNU's tools (GPL-3.0-or-later), its libraries (LGPL,
  MIT, BSD-3-Clause), the kernel's headers (`GPL-2.0-only WITH Linux-syscall-note`, which the author
  allowed on 2026-12-22), and the time zones, which are in the public domain. L46 says where the
  texts are.

Facts relied on (2026-12-18, Lean 4.37.1, run through the package):

- `textDocument/waitForDiagnostics` answers once a version is checked.
- `$/lean/rpc/connect` gives a session id. The interactive goals' tags hold `{ p }`
  references, and the function head of an application is not a tag of its own.
- `#print axioms` of an `omega` proof lists `Classical.choice` in 4.37.1, and did not in 4.36.
- Upstream's CI does not build the WebAssembly job in 4.37.1 (it is commented out). As
  upstream configures it, `lean.js` cannot start a thread: it waits for a Worker that never
  starts, and with `EXPORT_ALL` a Worker fails as it loads. `_lean/wasm.nix` fixes both.
- A module's native initializer is found with `dlsym(RTLD_DEFAULT, …)`. In the wasm build it
  is not, so Lean interprets the initializers instead.

Checked by `lean-conformance` (the kit through an unsafe-process remote), `lean-examples`
(every example twice; the goals and their tags; a tag's detail and definition; checking;
input, arguments and an exit code), `lean-native` (each example's output against `lean`
itself: its `--json` messages, and `--run` for a `main`), `tests/lean.spec.ts` in three
browsers, and the unit tests beside the code.

**Amended 2026-12-27.** Lean is nixpkgs' `lean4`, which is at 4.37.1 too and links CaDiCaL as this repository's own
build did (`_lean/toolchain.nix`, which is gone). It comes from nixpkgs' cache. The two toolchains of `_lean/wasm.nix`
build on it and were not built again.

### L24. TypeScript 7 and its own language server on its WebAssembly build; JavaScript stays on 6; a program's workers (2026-12-18)

TypeScript 7.1.2, the compiler in Go, ships an official WASI build,
`@typescript/typescript-wasip1-wasm` (`lib/tsc.wasm`, with WASI preview 1 imports only: no
threads, no `SharedArrayBuffer`). It is the `tsc` command (`_start`, the language server
included) and a reactor, which `typescript/wasm` (`instantiateWasm`, `WasmTransport`) hosts
under the synchronous API, `typescript/sync`. The TypeScript package now runs on it;
JavaScript keeps TypeScript 6.0.3.

- **TypeScript's own language server, on JSPI.** The `lsp` worker's first variant runs
  `tsc.wasm` as `tsc --lsp --stdio` (`server.ts`), with `probes: ["jspi"]`: JSPI is present in
  the frame in Chromium, Firefox and WebKit (the framework's `docs/browsers.md`). The server
  reads its input with a blocking read; its WASI host (`process.ts`, on
  `@bjorn3/browser_wasi_shim`, the one Koka and Agda use) suspends that read and its clock
  polls through `WebAssembly.Suspending` until the worker writes a message, and starts the
  server with `WebAssembly.promising`. Its file system holds `/tsconfig.json` and
  `/environment.d.ts`; the documents are its open files, under the tsconfig. `adapter.ts`
  passes LSP through: URIs rewritten (`playground:///` and `file:///`, a library's place as
  `playground://outside/`), the server's own requests answered in the worker, diagnostics
  pulled after each change for every open document, the changed one first (the server offers
  no other way, and sends no refresh when a change to one file changes another's), and
  published to the host, the inlay hint preferences sent as settings. A server that fails
  throws from a task of its own, which the frame reports as the worker's failure. The editor gets all the server offers: signature help,
  definitions, references, rename, formatting, code actions, semantic tokens and folding
  besides diagnostics, hover, completion and inlay hints.
- **The API without JSPI.** The second variant, with no probe, is TypeScript's API
  (`typescript/sync` through `typescript/wasm`), which answers within the call and so needs no
  suspension: one snapshot of a program over the open documents, moved on each change
  (`setFile`, `snapshot.update` with the changed files and `ensurePrograms`); diagnostics, and
  completion from the API's language service. The API has no quick info nor inlay hints yet:
  hover (`quickinfo.ts`) and inlay hints (`inlay.ts`) are built from its checker and AST as
  TypeScript's services build them. They stay in this variant only: the conformance kit asks
  every variant for hover and an inlay hint, and a reader whose browser lacks JSPI keeps both.
  They go with the variant, or when the API has its own. The run worker keeps the API, which needs no
  JSPI: `transpileModule`, and the type errors that Check counts (L79).
- **The options**, the same in both (`tsconfig.ts`, `tsc.ts`). Strict, the newest ECMAScript's declarations (`esnext`, L79),
  `ESNext` modules, `moduleDetection: force` (each document a module: top-level `await`, no
  shared scope), no DOM: the run's environment (`environment.ts`, console, timers, workers)
  is a file of the program. The `js` output and the run take `transpileModule`'s JavaScript.
- **Two builds.** JavaScript needs TypeScript only for its errors and its language
  service, which TypeScript 6's JavaScript does in 1.2 MB, against 10 MB for `tsc.wasm`; it
  keeps 6.0.3, the last release written in JavaScript. The packages shared one build; now
  each module builds its own (`modules/languages/javascript.nix`, `typescript.nix`), and the
  TypeScript module reads the shared run machinery as sources (`languages/javascript`:
  `execute.ts`, `console.ts`, `inspect.ts`, `positions.ts`, `environment.ts`,
  `worker-prelude.ts`, the build and grammar scripts).
- **npm.** `typescript-7` is an alias of `typescript@7.1.2` beside `typescript` 6.0.3, with
  `@typescript/typescript-wasip1-wasm` at the same version, exactly, as the wasm package
  asks. Both declare the `tsc` binary; npm links the packages in path order, so
  `node_modules/.bin/tsc` stays TypeScript 6's, which `lint` runs. Apache-2.0, with their
  notices in the package. Both are marked experimental upstream.
- **Workers.** A JavaScript or TypeScript program may start workers: `new Worker(url)` with a
  blob: URL the program made, classic only (`{ type: "module" }` is refused with a reason:
  Chromium starts no module worker from a blob: URL in the frame's opaque origin). The worker
  runs `worker-prelude.js` and then the program's script, joined into one blob (an
  `importScripts` of the program's URL would refuse a blob with no type in Firefox and
  WebKit, where `new Worker` takes it); its console prints to the run's output, and
  `close()` tells the run it ended. The run waits for the workers it started as it waits for
  timeouts, up to `SETTLE_MS` (15 s) after the module ran; then it ends them and says so on
  stderr. Stopping the run, or its end, ends them. An exception a worker does not catch fails
  the run. A worker has the frame's policy: no network, nothing the frame cannot do; no
  `SharedArrayBuffer` (the framework's threads variant). The workers a worker starts are the
  browser's own, ended with it. One a program starts from the browser's own `Worker`
  (`Object.getPrototypeOf(Worker)`) is not tracked: it lives as long as the run worker, as
  any worker could before.

Measured (2026-12-18, served from the loopback): the TypeScript package downloads 10.1 MB
compressed with the server (`tsc.wasm` 9.95 MB, `server.js` 0.01 MB, the run's bundle 0.12
MB), against 1.2 MB with TypeScript 6. From load to an editor with its language server: with
the server, 1.0 s in Chromium, 1.5 s in Firefox and 1.8 s in WebKit; with the API, 2.3, 1.6
and 3.4 s; JavaScript 0.6, 0.4 and 1.5 s. A run after that takes 0.01 to 0.16 s. Under Node, the
server answers `initialize` in 0.2 s and a change with its diagnostics in 15 ms; the API takes
8 ms for the same, 28 ms for a completion.

Checked by the unit tests (`adapter.test.ts`: the capabilities, diagnostics pulled and pushed
at their version, the server's requests answered, a place outside; `workspace.test.ts`: the
API's diagnostics, hover per kind of declaration, inlay hints, completion),
`typescript-conformance` in both variants of the language worker and `javascript-conformance`
(a type or syntax error, hover, completion, an inlay hint), and the specs in three browsers:
the server is the variant that runs (`variant: 0`), with signature help, which TypeScript 6's
package did not offer, and strict checks without the DOM; the workers' console, a message
answered, `close()`, an uncaught exception, a worker ended after 15 s, a module worker
refused; and a program's worker, and one it starts, reach no network (`fetch` to the site and
elsewhere, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts` of the site's own
script), with full headers and with none, while a blob script still loads.

### L25. Effekt 0.89.0 (2026-12-18)

Effekt moves from 0.82.0 to 0.89.0, the newest release. The compiler is still the Scala.js build
that effekt-lang.org's editor runs (framework D24), now built here from the release's tag rather
than fetched from effekt-website. Its JavaScript interface is unchanged.

- **The route: Effekt's own Nix build.** Effekt's flake builds its compiler with effekt-nix's
  `buildEffektFromSource`: zaninime/sbt-derivation (MIT), a fixed-output derivation of the sbt
  dependencies, then sbt offline. The package does the same with `sbt assembleJS`, the target
  the website's workflow runs: the tag `v0.89.0` with Kiama (a submodule), one source hash and
  one dependency hash per release (`modules/languages/effekt.nix`). It takes about four minutes
  (2.4 min for the dependencies, 1.3 min for the build). The output is not bit-reproducible:
  the order of the standard library's files and of the exported methods varies between
  builds, here as in the website's weekly builds of one tag, so the cache serves a single
  build.
  - Why: no wait on a weekly job that has lagged. effekt-website rebuilt 0.82.0 on 2, 9 and 16
    November while 0.83.0 to 0.85.0 were out, so those releases never had a website build.
  - effekt-nix itself carries no licence (rule 7 allows none without asking), so its recipe is
    followed and only sbt-derivation is an input (`nix/inputs/flake.nix`).
- **What a reader gains.** A diagnostic carries the compiler's notes and help after its text
  (`help: Did you mean count?`, an unused `resume` explained, a type mismatch's reason as a note,
  failing overloads as a tree), and its source names the phase that reported it (`effekt
  [typer]`); the workers pass both on, and a compile error's phase (`[deadcode-elimination]`,
  printed after its first line) becomes its source. Hover gives types and documentation also in
  a program with a type error (0.89.0 keeps the tree when typing fails); after a parse or name
  error the lexical fallback stays. `println` prints any value through its derived `show` (0.87.0). Runs
  are about twice as fast under Node (the first 2.4 s to 1.3 s, an example's 0.1 to 0.2 s to
  under 0.1 s), and the compiler is 0.61 MB with Brotli where it was 0.50 MB.
- **The grammar.** The upstream TextMate grammar (effekt-vscode) is the newest and does not know
  two additions to the language: an integer in eight hex digits (`0xDEADBEEF`, 0.83.0) and a raw
  line (`#| text`, 0.84.0). The vendored copy takes both as two rules, noted beside it and held
  by `grammar.test.ts`; a later copy of the upstream grammar that has them replaces it.
- **Not taken.** The compiler's `inferredCaptures` gives the Scala text of a capture set
  (`CaptureSet(Set(io))`), not Effekt's printer, so no inlay hints of captures; the JVM
  server's newer features (related information, definition links) are not in the JavaScript
  build. Scala.js's WebAssembly backend stays later: it ignores `@JSExport`, which the
  compiler's entry point is, and its gain (about 30% on computation) does not change how long
  overloads take.

Checked by `effekt-examples` (every example and its expected output unchanged; a diagnostic's
help and phase, a compile error's phase; eight-digit hex integers, raw lines and `println` of a
record, which 0.82.0 rejects; hover in a program with a type error), `effekt-conformance`,
`effekt-sources`, the unit tests and the spec in three browsers.

### L26. Prolog: SWI-Prolog 11 built from its release source (2026-12-18)

The Prolog package runs SWI-Prolog 11.0.3, the current stable release, built to WebAssembly
here from its release tarball with upstream's own CMake build for Emscripten
(`modules/languages/_prolog/swipl.nix`), in place of the `swipl-wasm` npm package (8.3.1,
SWI-Prolog 10.1.21, a development release).

- **Why from source.** SWI-Prolog's WebAssembly port is part of its main build
  (`cmake/port/Emscripten.cmake`, `cmake/EmscriptenTargets.cmake`); the npm package is a
  Docker wrapper around that build, released later (none yet for 11). Building
  it here takes each release when it is out, with nixpkgs' Emscripten and C libraries, and needs
  no other route than the one upstream documents (`build/WebAssembly.md`).
- **Flags.** The npm build's: `USE_GMP=OFF` (LibBF, MIT, for unbounded integers and rationals;
  GMP would make the image LGPL), `INSTALL_DOCUMENTATION=OFF`, the libraries as `.qlf` without
  their `.pl` sources; only the `swipl-web` target (loader, `.wasm`, `.data`). Upstream's
  defaults otherwise: single-threaded (the port forces `MULTI_THREADED OFF`), a 1 MiB C stack,
  JavaScript `setjmp`, the VM as one switch.
- **Reproducible, nearly.** Two builds of the same source differ in 8 to 10 of the image's 338 files
  (`nix build --rebuild .#prolog-swipl` fails), from two causes upstream has:
  - Under Emscripten, `'$stage_id'` in `boot/init.pl` is `random(1<<30)`, and every `.qlf`
    and `boot.prc` records the staging name it was written under: 273 files differed. A
    `postPatch` takes the branch upstream uses on every other platform, the process id: a
    constant under Emscripten, and enough, as a staging name need only differ between files and
    holds the file's name.
  - The rest (`boot.prc` and, in two pairs of builds, `chr` and its two parts, `shell`,
    `random_terms`, `prolog_auto_table`, `prolog_call_cycles`, `prolog_coverage`, `lynx/html_text`) come
    from the garbage collector, whose policy weighs measured CPU time: when it runs, and so the
    order in which atoms are reused, varies between runs, and shows in a dict's key order and
    in compiled clauses. Two runs of `qlf_make` with `gc` and `agc_margin` off give the same
    files. `boot.prc`'s ZIP entries also carry the time of the build. A fix in the build's own
    Prolog steps (GC off while compiling, `SOURCE_DATE_EPOCH` for the entries) is upstream's to
    make; a report is the author's to file.
- **C libraries.** zlib (required), PCRE2 (`library(pcre)`) and utf8proc (`library(unicode)`),
  each built with its own build system under Emscripten from nixpkgs' source. The image's
  packages are upstream's set for WebAssembly (`cmake/PackageSelection.cmake`: clpqr, plunit,
  chr, clib, http with sgml and json, semweb, pcre, utf8proc). The npm build leaves utf8proc
  out; that would save its Unicode tables (0.22 MB brotli), but a library is not cut for bytes.
- **What a reader gains.** The stable line: SWI-Prolog 11.0 and its point releases to 11.0.3,
  where 10.1.21 was a development release; and utf8proc's libraries, `unicode`, `uniname` and
  `unicode_security` (normal forms, character properties and names, confusables), with an
  example, "Unicode: normal forms and names", which fails on the old image. The libraries that
  loaded before still load (58 tried one by one, `clpfd`, `chr`, `pcre`, `sgml`, `csv` among
  them), and the other examples print the same. D43's "left out: pcre, sgml" no longer holds:
  both load and work, in 8.3.1 too. Threads and sockets stay out (`thread_create/3`,
  `call_with_time_limit/2`): upstream disables threads on Emscripten.
- **Cost.** The three files are 2.02 MB brotli (1.75 MB before; 0.22 MB of it utf8proc's
  tables), the package 2.1 MB. An instance starts as fast as before (the quickest of 28 in 33
  to 35 ms against 26 to 35, under Node 24 on a loaded machine), and runs as fast.
- **Not taken.** 11.1.x (a development series; 11.0 is the stable release upstream
  recommends). `WASM_EXCEPTIONS` (upstream's default is off; not measured here).
  `WASM_TAIL_CALL` (off upstream; the tail-call VM is slower, by upstream's own measurement). A threaded build (later, after the framework's
  threads variants and someone getting `MULTI_THREADED` to work on Emscripten upstream).

Moving the version: `version` and `hash` in `_prolog/swipl.nix`, the number that the example `unicode` prints
(`unicode.expected`), and the version and size in `docs/languages.md` and the README.

**Amended 2026-12-27.** SWI-Prolog 11.0.4, still the stable line. `foreach/2` no longer succeeds where the
instances of its goal disagree: `foreach(member(X, [1,2]), Z = g(X))` fails, where it answered `Z = g(X)`. A tabled
predicate that keeps the best answer (`min`, `max`, a lattice) no longer ends before it has found it. A cut in a
predicate tabled as `monotonic` has a message that says why it is not allowed. The editor checks a program with
`:- if($(Goal))` at once: `library(sandbox)`, which it asks whether the condition is safe, went round in it for 100
seconds. `tty_size/2` is not in the build, as SWI-Prolog now leaves it out for WebAssembly; there was no
terminal to ask before either.

The patch of `'$stage_id'` is still needed, as `boot/init.pl` has the random number as before, and so is what
`runner.pl` does about `library(wasm)` and about an `include` of a file that is not there: without either the old
faults come back. Nothing is held back. The download is as large as before. It is 2.3 MB, not the 2.1 MB that the
documents said: the image is stored with gzip (1.22 MB), and the older figure counted it with brotli.

### L27. Agda 2.9.0, built from its release (2026-12-18)

The Agda package moves from 2.8.0 to 2.9.0, the newest release (Hackage, 2026-11-13), and the
standard library from v2.3 to v2.4.1, the release tested with 2.9.0. The package's shape (two
workers, one Agda run per request, the `run`, `goals` and `normalise` outputs, a name's detail)
stays.

- **The route: Agda's own WebAssembly build.** 2.9.0 is the first release whose `Agda.cabal`
  builds for wasm32 unpatched (it drops `filelock` and `-threaded` there), and Agda's
  repository builds and tests it in a workflow of its own (`wasm.yml`: ghc-wasm-meta's GHC
  9.10, `wasm32-wasi-cabal build -foptimise-heavily`). agda-wasm-dist, which the package
  fetched until now, has no 2.9.0 build. The package builds the release's Hackage tarball the
  same way, in Nix (`modules/languages/_agda/wasm.nix`), then `wasm-opt -Oz`:
  - the dependencies are the plan cabal's solver made at a fixed index-state, each tarball and
    `.cabal` revision fetched by hash (`_agda/hackage.nix`, 86 packages), built as local
    packages with no index, as Koka's are; tests and benchmarks off, which also keeps out a
    cycle (QuickCheck, random, split);
  - alex and happy from nixpkgs, through the flag Agda has for that
    (`-fignore-build-tool-depends`);
  - `-fuse-xdg-data-home`, as agda-wasm-dist and ghc-wasm-meta's own Agda test build: the data
    directory is `$Agda_datadir/2.9.0`, which Agda fills with its built-in modules when it is
    missing; without the flag Agda writes nothing into the directory the worker gives it;
  - GHC 9.10, not the 9.14 of the Haskell package: Agda's workflow tests 9.10.
  - Not nixpkgs' Haskell set: it has Agda 2.8.0.2, and the versions it pins are Stackage's,
    not those Agda's own build solves for.
- **What a reader gains,** each held by a check that fails on 2.8.0 (on 2.8.0's package,
  `agda-examples` fails on exactly these):
  - qualified `do` (`Bind.do`, the operations taken from a module): a new example, "Qualified
    do", which 2.8.0 cannot parse;
  - the warning on unused imports, which a program turns on with
    `{-# OPTIONS -WUnusedImports #-}` (experimental upstream, so not on by default); 2.8.0
    refuses the option;
  - type errors worded as sentences ("The type Bool → Bool is not a subtype of Bool when
    checking …"): the error example's expected file now holds the whole message, on one line,
    not its first line.
- **Size.** The default modules' closure is 154 interfaces in 17.4 MB (16.1 MB with brotli;
  21.9 MB before), and the package is 22.5 MB with brotli where it was 28.8 MB.
- **The standard library is an option.** `engines.agda pkgs { libraries = [ ]; }` builds the
  package without it: `stdlib.bin` is an empty archive (the workers load it as before, with no
  path that fails), the example that imports the library and its licence are left out, the
  manifest's description does not name it, and the package is 6.4 MB. `agda-examples` runs the
  fixed programs on such a package too, where importing `Data.Nat` is an error and the
  description names no library. A site still chooses the modules with `libraries`.
- **Not taken.** A persistent Agda between requests (`--interaction-json` on JSPI, or a reactor
  as Koka's server) waits for the framework's variants; `--parallel` needs a threaded runtime,
  which GHC's WebAssembly backend does not have, and does not yet suit interaction (Agda's issue
  #8477); the JavaScript backend for running programs stays later.

Checked by `agda-examples` (every example twice, the goals and a name's detail, normalise,
the unused-import warning, the library imported, and the same without the library),
`agda-conformance` (the kit on every example, "Qualified do" among them), the unit tests and
the spec in three browsers. `Cmd_why_in_scope` answers as L21 relies on.

**Amended 2026-12-25 (L81).** The language server still runs a fresh Agda for each check, but asks in that
run for all the editor may want, and answers hover and completion from it.

**Amended 2026-12-27.** An Agda stays in each of the two workers between texts, where the browser can suspend
WebAssembly (JSPI), so the library is read once (`languages/agda/staying.ts`). Agda is not patched: it waits for
its next command in one WASI call, a poll of its stdin without a time limit, and is suspended there. The worker
finds out by itself whether the browser can; in one that cannot (Safari before 27, Firefox before 153), each text
has an Agda of its own, as before.

| from a mistake typed to its mark, median (the pause of 250 ms in it) | before | now |
|---|---|---|
| Chromium | 5.0 s | 0.75 s |
| Firefox | 3.8 s | 0.72 s |
| WebKit | 5.2 s | 0.65 s |
| Chromium on four slow cores, each shared with a busy loop | 17.6 s | 1.5 s |

The text imports `Data.Nat`, `Data.List` and propositional equality. A second run takes 0.3 to 0.5 s (1.0 s on the
slow cores) in place of 1.8 to 3.0 s (7.8 s). The first run is as fast as before.

- **The answers are a fresh Agda's.** A load sets Agda back to its first state, but for the interfaces it has
  read. It still remembers where each module's file is, so a text gets a new Agda if it imports what an earlier
  one was called, or is itself called as a module of the library or a built-in one. So does the first text
  after the library came. `agda-lsp` compares a series of texts with fresh ones, and fails without either rule.
- **The memory has an end.** Nothing leaks: the live data stay at 90 to 95 MB, and the rest is what the runtime's
  collector lets gather. With `+RTS -F1.2` an Agda has 135 MB after the first check and 164 MB after 400
  (without it 145, and about 350 after 40), and 191 MB with all the default modules. A WebAssembly memory never
  shrinks, so after a text that computed much, over 400 MB, a new Agda takes over, which reads the text's imports
  while the reader reads.
- **A check that nobody waits for is given up.** A computing Agda lets the worker hear its messages every 100 ms,
  and is told `Cmd_abort` once a newer text came or the reader pressed Stop. Agda then forgets what it read for that
  check. So the editor's Agda reads what a text is the first to import from the library before the text, by a load of
  its own that is never given up. That costs half a second (3.7 s for the first check in Node.js, 3.2 s without, and 5.0 s
  where no Agda stays), so a run's Agda does not do it: the reader waits for a run. From the first press to its answer takes
  about 0.1 s longer than with a new Agda each time (5.8 s in Chromium, 2.4 s in Firefox, 2.7 s in WebKit), and from a later
  one 0.3 to 0.4 s, where it took 1.7 to 2.3 s.
- **A check without an end gives way** to another document that waits for the same Agda, and its diagnostic says so:
  after 20 s in the editor, since the host restarts the worker when a hover has no answer for 60 s, and the other
  document's own check takes up to 30 s on a slow phone; after 60 s for a run, whose time begins with its turn.
- **Run and the goals have a second Agda that stays.** A page that checked and ran twelve texts in Chromium took
  906 MB at most, where it took 1,158 MB, since fresh Agdas pile up until the browser collects them. At rest it keeps
  more: 729 MB, where it kept 356 MB. One Agda for both workers would save the second one's memory, but a run would then
  wait behind the checks.

### L29. Gleam's own language server, in WebAssembly (2026-12-18)

The Gleam package's language worker runs Gleam's own language server, the
`gleam-language-server` crate of Gleam 1.19.2 (the newest release), built with `gleam-core` into
the package's one WebAssembly module (`languages/gleam/compiler`, wasm32-unknown-unknown and
wasm-bindgen, as Gleam's own `compiler-wasm`). It replaces the package's own hover and completion
on the typed tree (D44). `gleam_stdlib` moves from 1.3.0 to 1.3.2.

- **Why.** The editor gets all that `gleam lsp` offers: signature help, go to definition and to
  the type's definition, references, highlights, rename, formatting, Gleam's code actions,
  document symbols and folding, besides diagnostics, hover and completion. D44 held that the
  server needs a file system and threads. It needs neither: its IO is a trait, which the
  compiler's in-memory file system implements, and its only threads are the transport's.
- **The patch** (`modules/languages/_gleam/language-server.patch`, written to be offered
  upstream):
  - `LanguageServer::initialised` (a server whose client the host initialised, answered with
    `server_capabilities()`), `handle` (one message, as `run` takes it after waiting) and `pause`
    (the client is quiet: compile what changed). They are the steps of `run`'s loop, which now
    uses them, for a host that receives the messages itself. The worker cannot block on the
    connection, and lsp-server's handshake waits with `recv_timeout`, whose `Instant` panics on
    wasm32-unknown-unknown.
  - The time of an edit in memory comes from JavaScript's clock (js-sys) where
    `SystemTime::now` panics, each one later than the last: the build compares a module's time
    before its contents.
  - Not taken: wasm32-wasip1, which has a clock. Upstream's browser build and the rest of the
    package are wasm-bindgen's, and the step functions would still be needed.
- **The worker** (`lsp.ts`, `adapter.ts`). LSP passes through, with URIs rewritten. Each document
  is a project of its own, as each playground is: `playground:///<path>.gleam` is
  `/<path>/src/main.gleam`, the module `main` that a run compiles. A project is laid out as
  `gleam` leaves one after `gleam add gleam_stdlib`: `gleam.toml`, `manifest.toml` with Hex's
  checksum, and the library in `build/packages` (`project.json`, written by `stdlib.ts`).
  - The dependencies "download" by reading the manifest, as the CLI does once they are
    downloaded; the build lock is none, since nothing else builds in the worker.
  - Documents compile after a pause of 100 ms, as in `gleam lsp`, and before a request. A
    request the server lacks gets MethodNotFound from the worker and compiles nothing.
  - The server publishes diagnostics when they change, without a version. The worker adds the
    version it compiled, and publishes an empty list for a changed document that compiled clean.
  - The server's progress, its own requests and its messages to show stay in the worker. A
    panic is a trap: it is thrown from the listener, and the frame restarts the worker.
- **What the reader sees.** Completion labels a module's member with its module (`list.map`),
  and offers local variables and an import's members, but no keywords. A warning's hint is a
  diagnostic of its own, as in an editor. Hover ends with a link to the function on HexDocs.
- **One module for both workers**: 1.27 MB with Brotli, against 0.88 MB; the package is 1.4 MB.
  A page with an editor and Run fetches it once. `wasm-opt -Oz` makes it 9% smaller but 8%
  larger with Brotli, so it is not used.
- **gleam_stdlib 1.3.2.** On JavaScript, `string.replace` takes the replacement as text
  (1.3.0 read `$&` as the match), and other string functions are corrected there.
- **Not done**: the Erlang target, which could run on the Erlang package's virtual machines (L45).

Measured (2026-12-18, Node): the first diagnostics 0.12 s after the server starts (the library is
analysed once per project), a change and its diagnostics 13 ms, a hover or a completion under
10 ms. Each further document costs about 1.8 MB and 55 ms (20 documents: 44 MB); a project is
kept after its document closes.

Checked by the unit tests (`adapter.test.ts`: the handshake, URIs both ways, diagnostics at
their version and for a clean change, MethodNotFound for a request the server lacks),
`gleam-conformance` (signature help and a definition added), `gleam-behaviour` (completion of a
local variable, formatting, a code action, rename and references on the reader's document,
`string.replace`) and the spec in three browsers (signature help and formatting by their keys).
Each fails on the package before.

### L28. Python takes Pyodide's packages (2026-12-18)

`engines.python pkgs { libraries = [ "numpy" "Pillow" "matplotlib" ]; }` (or
`paidia.languages.python.libraries`) builds the Python package with Pyodide's own wheels of
those packages and of their dependencies. A program installs them by importing them, as in
Pyodide's own console: before each run the worker calls Pyodide's `loadPackagesFromImports` on
each file of the run, against the package's lock file. A site that names none gets the package
as before, its run's download 20 kB smaller (the lock below). **Amended 2026-12-26 (L84).** Every
package has one wheel, `tzdata`.

- **The wheels are Pyodide's, offline.** Each is fetched in Nix from Pyodide's CDN (jsDelivr,
  `pyodide/v314.0.8/full/`) by the sha256 its lock records, and shipped in `packages/` of the
  run worker's files. The package's `pyodide-lock.json` is the release's cut to those wheels,
  and Pyodide's `packageBaseUrl` points into the package, so nothing is fetched from elsewhere
  (the framework's D5): an import of a package the site did not name is Python's own
  `ModuleNotFoundError`, not a download. Pyodide's "Loading numpy" messages stay out of the
  output; its errors go to stderr.
  - Names resolve against `languages/python/vendor/pyodide-lock.json`, the release's own lock
    (`checks.python-pyodide-lock` compares them), by PEP 503 (`Pillow` is `pillow`), with every
    `depends` closed over. Reading the fetched release at evaluation time would import from a
    derivation, as for ty's `Cargo.lock`.
  - Why not micropip: it resolves against an index, which is a network; the lock already names
    every wheel and its dependencies.
- **Licences.** `licences` in `modules/languages/python.nix` holds each name a site may give,
  checked against AGENTS.md rule 7: `ids`, the wheel's own licences (its METADATA and licence
  files: matplotlib's carry the DejaVu and STIX fonts' texts), and `bundles`, what Pyodide's
  build put into the wheel without its text. Pillow links FreeType 2.13.3, LibTIFF 4.4.0, libjpeg
  9f, zlib 1.3.1 and libwebp 1.2.2 (`PIL.features`); matplotlib links FreeType, Qhull 2020.2 and
  its vendored Agg 2.4, and ships the BaKoMa Computer Modern fonts (`LicenseRef-BaKoMa`), the
  Computer Modern metrics (`Knuth-CTAN`), Adobe's metrics (`APAFML`) and Humor Sans (`OFL-1.1`,
  added by Pyodide's recipe).
  - Their texts ship in the package's `licenses/`, fetched by hash from each release's source
    at that version (`_python/notices.nix`; SPDX's texts for Knuth-CTAN, APAFML and OFL-1.1;
    Agg's is the notice heading its sources, `LicenseRef-Agg`). `licenses/index.json` maps
    every licence the wheels add to the files that hold its text (a wheel's own, as
    `packages/<wheel>!<member>`, or a notice; in a built site the wheel is the blob the
    manifest's run worker names by that path and its hash), and
    `checks.python-package-licences` fails when one has none or a file is missing.
  - The package's `license` joins them all (L31; for numpy, Pillow and matplotlib 261
    characters, within the manifest's 1024).
  - Pillow is `MIT-CMU` (its pyproject's expression; the CMU variant of HPND) and matplotlib
  `PSF-2.0` (its licence agreement is PSF-2.0's text; SPDX's entry names matplotlib as its user):
  the author allowed both for these wheels on 2026-12-18, now in rule 7. On 2026-12-19 the
  author allowed the licences of libraries and fonts bundled unmodified inside an approved
  package: FTL, IJG, Qhull, Bitstream-Vera, `LicenseRef-BaKoMa`, Knuth-CTAN and APAFML (SPDX
  ids, checked against SPDX's list 3.28; BaKoMa has none), now in rule 7. Agg's notice
  (`LicenseRef-Agg`) is a permissive one like those rule 7 names. The table holds numpy,
  Pillow, matplotlib and their dependencies, sympy and mpmath; any other name is an evaluation
  error until its licence is checked and added.
- **Figures are images.** The worker makes `module://_paidia_matplotlib` (`backend.py`)
  matplotlib's backend through `MPLBACKEND`: `plt.show()` writes each open figure as SVG with
  matplotlib's SVG renderer (no date, so the same figure gives the same image) and closes it, as
  matplotlib-inline does in a notebook; Agg's canvas class is only the figures' canvas. The SVG
  is an `image/svg+xml` item, the protocol's only image kind, between the text printed before
  and after. matplotlib stays loaded between runs, so a run's end closes the figures it did not
  show and restores `rcParams` (`rc_file_defaults`): a style one run sets is not the next's.
- **Time.** With packages, installing them and the program are two steps of the run (the
  framework's D57), each under the run's 20 s. In Chromium on a desktop the first run of a plot
  of numpy's values takes 3.3 to 5.2 s, the program's step (the imports and the first figure)
  2.4 to 3.0 s: a margin of about 6.5, or 1.6 on a machine four times slower. Chromium's CPU
  throttling cannot measure it: it slows a page, never a worker ("Operation is only supported
  for pages, not workers").
- **ty sees them.** When a site names packages, the lsp worker gets `site-packages.json`: each
  Python file of a wheel whose top-level package carries types (PEP 561's `py.typed`, or stubs),
  its stub where there is one, never tests. They are written into ty's project before ty's
  `extra-paths` names their directory, so `import numpy` is no error, `np.zeros(3)` is an
  `ndarray`, and completion offers numpy's names. six, pytz, python-dateutil and fonttools carry
  no types and are left out; an import of one inside a stub is an unknown type.
- **Modules stay between runs.** A run forgets the modules it added unless their files are on
  the interpreter's own search path (the standard library's zip, `lib-dynload`,
  `site-packages`). numpy's extension cannot be loaded twice, and a package keeps the standard
  library's modules it imported. Before, the check compared with sysconfig's `//lib/python3.14`,
  which no module's path starts with, so every module was forgotten.
- **Sizes** (compressed, `nix build .#python-packages`, numpy, Pillow and matplotlib): the run's
  download 18.3 MB (5.5 MB without packages), the editor's 6.4 MB (5.6 MB). **Amended** by L95: without
  packages 5.2 and 5.1 MB. Every file loads with its worker, as the framework does not fetch a file
  on demand yet (`lazy`, not built). In Node, the first `import numpy` takes 0.7 s and the first `import matplotlib.pyplot` with a
  plot 2.3 s.
- **The browser tests' package.** `packages.e2e-playgrounds` is `packages.playgrounds` with the
  packages of `e2ePackages` (`modules/dev/e2e.nix`); Python adds `python-packages`, which
  `tests/python.spec.ts` runs on the page `python-packages.html`.
- **Not taken.** Interrupts (`setInterruptBuffer` needs a SharedArrayBuffer: after the
  framework's threads variant); PNG figures (no such item kind); wheels outside Pyodide's lock.

Checked by `python-packages` (numpy, Pillow and matplotlib imported twice; a figure an image
between two lines; no figure left for the next run; an unnamed package an import error; ty
resolves numpy and matplotlib and gives an array's type), `python-conformance`
and `python-input` on the package without packages, and the spec in three
browsers (a figure drawn in a playground; ty's error on `n: int = np.zeros(3)` alone).

**Amended 2026-12-27.** ty is Ruff 0.17.8's. ty has releases of its own, and each takes a commit of Ruff's
repository: 0.17.8 holds all of the newest, 1.5.0, and a few later changes. So the module goes on following Ruff's
tags. ty's project publishes no WebAssembly build, so it is still built here, and still without the feature
`deflate` (L95).

- **For a reader.** A name in the middle of a chain, as in `foo.bar.baz`, has completions; there were none. A
  document of 200 small functions is checked in 0.10 s, where it took 0.14 s. The rule `unused-awaitable` is now
  called `unused-coroutine`.
- **Size.** ty's module is 5.5 MB in the package, 5.0 MB before. ty's own code grew, from 18.9 to 21.4 MB unpacked;
  its stubs are nearly as large as before.

### L30. Scala 3 on its own compiler, built to WebAssembly by Scala.js (2026-12-19)

The Scala package runs the Scala 3 compiler itself in the browser: EPFL's fork
`univalence-xyz/scala3-on-wasm` (Apache-2.0) cross-compiles the compiler and the Scala.js
linker with Scala.js 1.22.0 to one WasmGC module. The package takes the fork's newest branch,
`js-3.9.0-RC3` (Scala 3.9.0-RC3; the fork has no tag and no newer branch), built from source in
Nix the way the fork builds it: `sbt scala3-compiler-sjs/packageBrowserBundle`.

- **A release candidate, behind.** Rule 6 asks for the newest standard: Scala's newest release
  is 3.10.1 (2026-11-11), and the fork's newest compiler is 3.9.0-RC3. The author decided on
  2026-12-19 to take the fork now at its newest version, as an exception, and to move to a
  newer Scala once the fork or upstream reaches it: a newer branch of the fork, or a Scala
  release whose compiler upstream builds for the browser. The module header of
  `modules/languages/scala.nix` says how to move. The fork has no tags: a rebuild from source
  needs the pinned commit to stay reachable on GitHub (the cache keeps the built package).
- **Why the fork.** Upstream Scala has no compiler for the browser yet (`scala/scala3` has no
  `compiler/src-sjs`; Scala.js's lead means to merge the prototype the fork continues), and
  Scastie compiles on a JVM on its servers. The fork is the only build of the real compiler
  that runs in a browser; its worker (`BrowserIDEWorker`) is the fork's own way to use it, and
  the package drives that worker rather than the compiler's entry points. Proprietary routes
  (CheerpJ) are out by rule 7.
- **The build.** sbt through `sbt-derivation` (as Effekt's, D24): a fixed-output derivation of
  what sbt resolves for the projects the bundle needs, then the build offline (Scala 2.13's
  library, the compiler with Scala 3.8.4, the libraries and the compiler again for Scala.js, the
  link to WebAssembly). The build reads its commit with JGit, so the source gets a repository of
  one commit; `RELEASEBUILD` gives the version without a snapshot suffix. About 5 minutes, and
  12 GB of heap. `scala-compiler.json` names the commit (`gitSha`).
- **The class path.** What a program compiles against: `rt.jar`, the Java part, and the Scala
  and Scala.js libraries. The jars are repacked stored (the transfer is compressed; a deflated
  jar is not compressed again) and trimmed: the Scala library without its Scala.js IR (a run
  links `scala-runtime-ir.zip`), `rt.jar` to `java/`, `javax/` and the classes their
  signatures name (`classpath.ts`: 3741 of 7634; with `java/` and `javax/` alone the compiler
  reports a bad symbolic reference to `jdk.internal.reflect.ConstantPool`). The class path
  goes from 27.6 MB to 11.7 MB as served, the package from 57 MB to 41 MB.
- **`rt.jar`'s licence, allowed by the author.** `rt.jar` is `java.base` of the build's
  OpenJDK 21, trimmed, its classes unmodified, shipped with its legal files under
  GPL-2.0-only WITH Classpath-exception-2.0 as the compiler's class path. The compiler reads it
  as data and never runs it. L20 lists another toolchain's library inside a package as "ask
  first"; the author allowed this case on 2026-12-19 ("Yes, allow it"). Scala.js's own javalib
  (Apache-2.0) cannot replace it: its jar holds only `.sjsir` (1169 files, no `.class`), and
  the compiler types against class files; with it as `rt.jar` the compiler crashes
  (`AssertionError: assertion failed: asTerm called on not-a-Term val <none>`). Scala.js too
  compiles its programs against the JDK's classes.
- **Notices.** Beside the files: the fork's (Scala 3's) licence and notice, Scala.js's
  (`scalajs.LICENSE`, `scalajs.NOTICE`), scala-asm's (`asm.LICENSE`, BSD-3-Clause, in the
  compiler), JSZip's and pako's (`pako.LICENSE`: MIT, its zlib port under Zlib), and
  `rt.jar.legal/`. The `license` expression names each, 130 characters.
- **One patch, meant for upstream.** The fork's run drops what a program printed when it
  throws, and gives the exception's message alone. `_scala/run-exception.patch` catches the
  exception in the program's runner: `run-result` then carries the output, ended by the
  exception as the JVM words it (`Exception in thread "main" java.lang.IllegalStateException:
  boom`), so the fork's own clients show it unchanged, and the exception alone as `exception`,
  which the fork's `client.js` passes on and its npm README documents. The package shows the
  output on stdout and the exception on stderr. Not sent upstream yet: the author's to send.
- **Two workers on one module.** `lsp` compiles as the reader types (300 ms after the last
  change) and gives the compiler's errors and warnings with their ranges; `run` compiles, finds
  the entry point (a `@main` method or an `object` with `main`), links the program with Scala.js
  to an ES module and imports it from a `blob:` URL, so the policy is `wasm`. The fork's worker
  is written for a worker of its own; a bridge (`compiler.ts`) keeps its message listener aside
  and takes the messages it posts, beside the playground's JSON-RPC. The fork's loader fetches
  the module by the package's path (Node's `file:` branch dropped), and its bundle becomes one
  ES module imported from a `blob:` URL.
- **What it needs.** WebAssembly 3.0 (GC, exception handling with `exnref`, tail calls) and
  JSPI: the variant's `probes`; a browser without one gets the framework's notice. The tests'
  Chromium, Firefox and WebKit have them in the default frame; a released Safari without JSPI
  gets the notice. The module also imports the `js-string` builtins (with
  `importedStringConstants`), and the fork's loader has no fallback: an engine with JSPI and
  without them fails to instantiate the variant. The framework has no probe for them; the
  three browsers have them.
- **The run's limit is three minutes** (`timeoutMs`, 2026-12-19; it was one). The first run takes
  28 s in Firefox on a fast machine, 37 s on one core and 91 s on half a core, so a minute stopped
  it on a small machine. A page's `run-timeout` only shortens a run.
- **Speed, and WebKit.** In the tests' Chromium the worker starts in 5.5 s (the first compile
  included), the first run takes 11 s (the run's worker starting) and the next 0.6 s; Firefox
  15 s, 24 s and 1.3 s. WebKit (Playwright's build) passes the probes but cannot run it: 160 s
  to start, a compile after that more than five minutes, past the run's limit. Measured:
  - The fork's own npm bundle on a plain page, no frame: Chromium runs a program in 9.5 s,
    then 0.3 s; WebKit in 190 s, then 110 s, and both runs print nothing. So it is the engine
    on this module, not the frame.
  - A compute loop runs as fast called directly as through `WebAssembly.promising`, in a
    worker, in both browsers: suspendable stacks are not the slow tier.
  - With JSC's in-place interpreter off (`JSC_useWasmIPInt=false`) the runs take 138 s and
    176 s: tiering is not the cause either. A second run slower than the first points at the
    heap (GC) instead.
  - Small modules of each feature the build uses (tail calls, `exnref`, GC allocation, the
    `js-string` builtins, calls to JavaScript) run at about Chromium's speed.
  The spec skips WebKit; the package's description says Safari cannot run it yet. No probe
  tells speed, and the package does not look at the browser's name. A WebKit bug with the
  fork's bundle as its reproducer is the author's to file.
- **Not offered.** The fork gives no hover and no completion: hover is not served, and completion is of
  class names alone (L93). No standard input: the fork replays the program with each new line and
  echoes it, which is not a terminal; a program that reads it ends with a line that says so. Numbers print as Scala.js
  prints them (`2.0` as `2`). A quoted macro of the reader's own cannot be used: Scala 3 calls
  a macro only from another file, and the package compiles the one document (a page's setup is
  put in it too). The standard library's macros work (the `f` interpolator of the example "An
  enum and a match" is one); each links the compiler's IR, so the package ships it.
- **Size.** 41 MB as served: the compiler's IR, which a macro links (20 MB, in two parts), the
  class path (`rt.jar` 4.7 MB, the Scala library 6.4 MB, Scala.js's 0.7 MB), the runtime's IR
  (6.2 MB) and the module (2.6 MB). All of it loads at start, as the framework does not load
  lazy files yet (its D69); the compiler's IR, fetched at the first macro, is the first to
  make lazy then. Each worker holds its own compiler and heap; their memory is not
  measured. **Amended:** the compiler's IR is lazy (the framework's D189), and both archives of IR are
  smaller as served (L95).

Checked by `scala-conformance` (a type error at its place, every example with its output, a
cancelled run), the unit tests of `sources.ts` and `classpath.ts` and the spec
in Chromium and Firefox.

**Amended 2026-12-26 (L83).** The patch is `_scala/run.patch`, and does more: streams, arguments,
places of exceptions, names of what is missing. A program takes arguments; it still has no standard input.

### L31. The lock moves to framework 9954a6c; long prints whole (2026-12-18)

- **Lock.** `paidia` moves to the framework's `9954a6c`: every limit a worker keeps is a `MAX_*`
  name of `@paidia/protocol` (three renamed with no alias, none used here); `serve()` checks
  each answer and `emit()` cuts a text or ANSI item longer than one message (16 Mi
  characters) into pieces; `headers.json` is strict; a manifest's `license` takes 1024
  characters. Its npm packages' dependencies are unchanged, so both npm locks stay. The site
  builds and its headers pass the stricter checks as they were.
- **Goals' limits by name.** In place of their own copies, and of the tests that held those
  equal to the schema, Rocq takes `MAX_GOALS`, `MAX_HYPOTHESES`, `MAX_HYPOTHESIS_NAMES`,
  `MAX_HYPOTHESIS_NAME_LENGTH` and `MAX_TAG_ID_LENGTH` from the protocol; Lean the same but
  `MAX_TAG_ID_LENGTH` (its tag ids are short); Agda `MAX_HYPOTHESES`,
  `MAX_HYPOTHESIS_NAME_LENGTH` and `MAX_TAG_ID_LENGTH` (one goal, one name a hypothesis). Rocq's
  and Agda's tag ids are bounded by `MAX_TAG_ID_LENGTH` (also 256). A goal's new
  `name` was not taken then; Lean's and Rocq's goals now fill it (L46). Agda's inspect `contents`
  past `MAX_INSPECT_CONTENTS_LENGTH` (64 Ki) stays an error, now one that names the bound.
- **A print longer than a message arrives whole.** Each runner's spec (Lua, Prolog, Python,
  JavaScript, TypeScript, OCaml, OxCaml, Koka, Effekt, Haskell, Scheme, Gleam, Scala, Standard
  ML) runs a program that prints 17 Mi `x` and expects all of them, in several items
  (`tests/long-print.ts`). **Amended** by L94: `checks.long-print` asks it of 49 languages under Node.js, and
  JavaScript's spec in the browsers. Two packages fell short:
  - OCaml's and OxCaml's toplevel cut what a phrase printed at 20 000 bytes, with a notice,
    from before the worker library cut items to fit messages: the cut is gone.
  - Scheme's driver escaped its output for JSON in Scheme, at about 3 s a megabyte in
    Chromium, past the run's 20 s: `json-string` is now C in `playground.c`, as `pg_error`'s
    escaping already was. **Amended** by L87: what a program prints no longer goes through JSON.
  SWI-Prolog refuses a repeat count of 17 Mi in `format/2`, so Prolog's step writes 1024
  pieces; Standard ML's builds its text by doubling, as SOSML interprets.
- **The site's static code.** The framework now draws `.pg-static` inside `.pg` only and
  leaves a page's own `<pre class="pg-static">` to `static.css`. The site's rule for inline
  code (`.site-main code`, 0.9em of another monospace) reached the static code's `<code>` and
  beat `static.css`'s layered `font: inherit`: it now skips `.pg-static`, so the static code
  is in the editor's type (14 px on 21 px lines) and the code's box keeps its place when the
  editor arrives.
- **Python's licence in full.** The package's `license` is the whole SPDX expression (261
  characters with numpy, Pillow and matplotlib), and `LicenseRef-pyodide-packages` is gone;
  `licenses/index.json` says in one sentence where its paths are in a built site.
  `REUSE.toml` named neither, so it is unchanged.

### L32. The lock moves to framework c7fba04; Lean declares its features (2026-12-18)

- **Lock.** `paidia` moves to the framework's `c7fba04`: variants by requirement (`requires`,
  `lacks`) and `workers[].remote.features` (its D160). No package here has a threaded
  variant, so none declares `requires`. Its npm packages' dependencies are unchanged, so both
  npm locks stay. Nothing here uses a name its `docs/migrating.md` changed.
- **Lean's features on the remote.** Lean's only worker runs on a remote, and the remote's
  `hello` arrives after the reader's consent: too late for the page to name `checking` at
  `initialize` from it. `source.json` now declares `remote.features: ["checking",
  "inspect"]`, so a page and the kit know them from the manifest. The adapter sends an empty
  list of diagnostics at once to a host that named `checking`, which hears what Lean still
  checks; it holds one until the end of that version's check only for a host that did not.
- **Scheme's answers.** `playground.c` checks the two allocations that copy an answer
  (`pg_error`, `pg_call`): without memory, a call answers `{"error": "out of memory"}`, a
  static text. A text too long for `pg_escape`'s count to fit a
  `size_t` is refused the same way, so that bound does not rest on the module's memory limit.
  Not tested: a failed `malloc` needs a heap near the module's 768 MB.

### L33. Ruby on CRuby's own WASI build (2026-12-21)

The Ruby package runs CRuby 4.0.10, the newest stable release, as one WebAssembly module (`ruby.wasm`).

**Amended 2026-12-26 (L84).** CRuby 4.1.0, of 25 December 2026. nixpkgs has no Ruby 4.1 yet, so
`_ruby/ruby.nix` makes it with nixpkgs' own function, and takes nixpkgs' once there is one. With it come
TypeProf 0.33.3, RBS 4.4.0, repl_type_completor 0.1.18, minitest 6.1.0 and Prism 2.3.0.

- **Whose build it is.** WASI is a platform of CRuby itself: `wasm/` in Ruby's source holds
  setjmp, fibers and the garbage collector's stack scan, all on Binaryen's Asyncify.
  [ruby.wasm](https://github.com/ruby/ruby.wasm), the Ruby project's own distribution of that
  build, gives the configuration (static extensions, wasi-sdk). `modules/languages/_ruby/wasm.nix`
  follows its recipe on nixpkgs' `ruby_4_0` source, so a move of the lock moves Ruby. The
  prebuilt files of ruby.wasm are not taken: Nix builds from source, and the playground needs its
  own `main`.
- **What differs from that recipe:**
  - `_ruby/fibers.patch`, the one patch of Ruby's C code. While a fiber waits, the local variables
    of its C functions are in a buffer of Asyncify's, which Ruby's garbage collector does not look
    at. It freed objects in use, so that `["a", "b"].map { |s| s + gen.next.to_s }` could print
    wrong text and still end well. The patch marks that buffer. It also frees the setjmp buffers of a
    fiber that never ends, as that of an enumerator read with `next` does not: without it a program
    could read some 1,200 enumerators in all. Neither Ruby's newer source nor ruby.wasm has either
    part (2026-12-22).
  - `languages/ruby/playground.c` takes the place of `main.c`, the file CRuby keeps apart for
    embedding: it runs a script as `ruby` does, or keeps Ruby alive and calls it.
  - The buffers in which Asyncify saves the stack are larger, by Ruby's own switches (setjmp's is
    24 KiB in ruby.wasm, 256 KiB here): with 64 KiB a program ended at 100 nested `sort_by`
    blocks. Now 100 of those, or 300 nested `sum` blocks, work in the three browsers; Chromium
    stops first, at 200 and 400.
  - The tables that convert East Asian encodings and phones' emoji are left out: 0.6 MB of the
    download, from several sources, some with terms of their own. `encode` converts between UTF-8,
    UTF-16, UTF-32 and the single-byte encodings; any other raises
    `Encoding::ConverterNotFoundError`.
  - The extensions are those a page can use: no zlib, openssl, sockets, pty, objspace or ripper.
- **Two workers on one module.** `run` starts a fresh Ruby with a fresh file system for each run.
  `lsp` keeps one Ruby, which answers through `languages/ruby/server.rb`. A program that never
  ends restarts the runner, not the editor.
- **Diagnostics are CRuby's own.** Prism is the parser of Ruby 4.0, so the module that runs a
  program also checks it as the reader types, with the same messages and with Ruby's warnings.
  Prism's separate npm build (`@ruby/prism`) would be a second parser at another version.
- **Hover and completion from what Ruby ships.** TypeProf 0.31.1 infers types, RBS 3.10.0 holds
  the signatures and documentation of the core and standard library, and repl_type_completor 0.1.12
  is irb's completion. All three are gems of Ruby's own distribution and run unmodified.
  `server.rb` gives them stand-ins for what they name and never use here (RubyGems, Ripper, RBS's
  command line, `open3`). TypeProf's own messages are not shown: it reports errors in correct
  programs (a `Struct.new` with a block).
- **Four outputs,** each of its own: `run`; `types`, the program's signatures as TypeProf infers
  them; `bytecode`, the instructions of Ruby's virtual machine, linked to their lines; `tree`,
  Prism's syntax tree. Only `run` runs the program. The other three follow the text. `types` is an
  estimate: TypeProf puts the methods defined in a block of `Struct.new` in `Object`, for example.
- **What cannot work, and how the reader learns it.** The package's description names it too.

  | What | What happens |
  |---|---|
  | `Thread`, `Timeout`, `Ractor` | WASI has none: `NotImplementedError` at the call |
  | other programs: `system`, backquotes, `spawn`, `exec`, `fork`, `IO.popen` | `NotImplementedError`: "this playground has no other programs". Not `nil`, from which a program would draw a conclusion |
  | `Process.kill` to another process, or with a signal WASI cannot deliver | `NotImplementedError` with the signal and the process. For `KILL` to the program itself Ruby would return 1 and go on |
  | sockets, openssl, zlib | `require` raises `LoadError` |
  | gems | no RubyGems: `require` finds the standard library and the bundled gems below |
  | time zones | times are UTC; fixed offsets work. A program that sets `TZ` to another zone is told on stderr |
  | many fibers | each takes about 2 MB and 2 ms, and so does each `Enumerator` on which `next` or `peek` is called: some 450 can be open at once, then comes `NoMemoryError`, or the run stops. A program can open any number one after another: a merge sort of 8,000 numbers with `next` works |
  | endless recursion of methods | `SystemStackError`, which a program can rescue |
  | endless recursion through blocks | WebAssembly's own stack ends first: the run ends with "stack level too deep", which a program cannot rescue |

  A run that stops for another reason ends with "Ruby stopped: it ran out of memory or stack, or
  has a fault of its own". A program that ends by a signal (`raise Interrupt`) shows Ruby's message;
  if a handler of `at_exit` raises after it, the module stops too, and the reason names the signal as well.
- **Files** are in memory and new for each run, on the languages' own WASI host (`languages/wasi.ts`, L90),
  which has the rights, times and errors that `Tempfile`, `File.mtime` and `Dir.mkdir` ask for. `flock`
  always succeeds. Missing are symbolic links and `File.chmod`, which raise.
- **Output** goes out at once for the first 100 writes, then in batches of 40 ms. Of a program that
  writes more and then never ends, the writes of the last 40 ms are lost. **Amended 2026-12-25 (L76).** The framework's
  `print()` counts them: 500 at once, and one more earned for each 40 ms.
- **Differs from a desktop:** integers of the machine have 4 bytes (`1.size`, `[1].pack("l!")`), and
  `Math.gamma` can differ in the last digit.
- **The library.** Ruby's standard library without what needs the missing extensions, and the
  bundled gems abbrev, base64, benchmark, bigdecimal, csv, getoptlong, logger, matrix, minitest,
  observer, ostruct, prime and pstore. test-unit is left out: it does in 80 KB what minitest does in
  33 KB.
- **Size.** 2.7 MB with brotli: `ruby.wasm` 1.6 MB, the library 0.4 MB, TypeProf and the
  signatures 0.15 MB, and the signatures with their documentation 0.4 MB. Only the editor's worker
  loads the last. A page that only runs programs still downloads TypeProf for the output `types`:
  the build tools have no way yet to mark a file as loaded on demand.
- **Times.** Measured in the framework's harness page on 16 cores at a load of 80 to 100, so none is a
  full-speed figure. The last three columns hold the whole browser to half a core.

  | | Chromium | Firefox | WebKit | Chromium, half | Firefox, half | WebKit, half |
  |---|---|---|---|---|---|---|
  | both workers start (files from the same machine) | 1.6 s | 1.6 s | 1.8 s | 3.5 s | 2.3 s | 6.2 s |
  | the first run after that | 0.3 s | 0.2 s | 0.2 s | 1.4 s | 0.2 s | 1.7 s |
  | the next run | 0.2 s | 0.2 s | 0.1 s | 1.0 s | 0.4 s | 1.6 s |
  | a run that ends in an exception | 0.4 s | 0.5 s | 0.7 s | 1.7 s | 1.4 s | 4.9 s |
  | the first `types`, which loads TypeProf | 5.0 s | 6.7 s | 7.2 s | 14 s | 12 s | 55 s |
  | hover in the editor, which loads the documentation too | 6.2 s | 9.8 s | 13 to 27 s | 11 s | 8.2 s | 42 s |

  Later answers of `types` and hover take under 0.1 s, in WebKit on half a core under 0.5 s. The limits are
  at least twice the slowest figure: 120 s for `types`, which says that it is loading, and 20 s for the
  other outputs. A hover on a name that comes before the types are there says so after 1.5 s.
- **The types load in pieces** of about 0.2 s, in a fiber of Ruby's that `server.rb` pauses, so that the
  worker answers a run in between. A run asked for at that moment took 6.3 s at most, in WebKit on half a
  core, where one alone takes 1.6 s. In one piece the load would hold it beyond its limit of 20 s.

Checked by `ruby-conformance`, `ruby-input`, `ruby-behaviour` (the library, what
cannot work, deep recursion, fibers, the editor's answers), the unit tests of `messages.ts` and the spec in
three browsers.

### L34. C and C++ on clang and lld, built to WebAssembly (2026-12-22)

Two packages, `c` (C23) and `cpp` (C++26, as far as LLVM 23 has it), on one toolchain: clang and
lld in one WebAssembly module compile the program to WebAssembly and the run worker runs it.

- **Whose build (L47).** YoWASP's, which publishes LLVM, clang and lld for WASI as
  `@yowasp/clang` on npm and rebuilds them for each release. Built here from LLVM's release
  tarball with Nix, by YoWASP's recipe (`codeberg.org/YoWASP/clang`): one multicall program,
  link-time optimization, no threads. Not the npm module: it is LLVM 22 with assertions on. LLVM is
  23.1.8, the newest release.
- **YoWASP's patch,** its one commit on LLVM, fetched from its repository: it makes the use of
  what WASI does not have (processes, signals, sockets, `mmap`) conditional in LLVM's support
  library. clang and lld have no other; a small one puts `opt` beside them for LLVM IR (L48).
- **A small patch for clangd** (`_cc/clangd.patch`, some twenty lines). LLVM leaves clangd out of a
  build without threads, though its own option `-sync` does all work in the calling thread. The
  patch lets the build have it, makes the one query that starts a thread even then wait until its
  answer is asked for, and adds two functions that LLVM's support library lacks without threads
  and signals.
- **Sysroot.** wasi-libc, libc++ and compiler-rt from the WASI SDK 34, as released, without
  `crypt` and `fmtmsg`: each has a licence of its own and hardly a use. Not 35: its C++ exceptions
  need the compiler the SDK patches. **Amended 2026-12-27:** LLVM's main branch has that change, so
  35 comes with LLVM 24.
- **A small patch for the C library** (`_cc/libc.patch`, compiled into the SDK's archive). C23's
  `%b` of `printf` and `scanf` and the prefix `0b`, which musl's newest release lacks (it printed
  nothing from there on, without an error); `malloc`'s own checks report a damaged heap; a signal
  ends a program with its status; `signal` gets a second name, by which `runtime/abort.c` finds the
  program's handler. A program that sets none may have a `signal` or `raise` of its own.
- **Two workers.** `run` has clang and lld. `lsp` has clangd, a module of its own, so a page whose
  reader never presses Run never loads the compiler. WebAssembly has no processes, so clang's driver
  prints its commands (`-###`) and the worker runs each as an instance of its own over a file system
  in memory (`toolchain.ts`, `languages/wasi.ts`).
- **Speed.** libc++'s headers take seconds to read. The `#include`s at the top of a text are
  precompiled the first time and read back after that: a later check takes about a fifteenth of the
  first. The last four such heads are kept (some 14 MB of memory each), for a page of several
  playgrounds. `import std;` reads a module compiled with the package (`modules.ts`): the first run
  takes a third of the time that `<print>` and `<ranges>` do. A run compiles with `-O0`: twice as
  fast as `-O1`, and no undefined behaviour is optimized away before it is found.
- **Undefined behaviour** that is found ends the program with a message, and its place where clang's
  check has one:
  - by `-fsanitize=undefined`, with a runtime of ours (`runtime/ubsan.c`), since compiler-rt's has
    no WASI port and its minimal one says neither the values nor the place: a signed overflow, a
    division by zero, a shift too far, an index outside an array of a declared size, a null or
    misaligned pointer, a missing `return`. A tight loop takes twice as long with it;
  - by libc++'s hardening in debug mode: an index out of a vector's bounds, an empty optional's
    value;
  - by `-fstack-protector-strong`, when the function returns: a local array written past its end by
    a pointer or by `strcpy`. No cost could be measured;
  - by `malloc`'s checks: memory freed twice, or freed without `malloc`;
  - by WebAssembly: an address outside the memory, a call through a wrong function pointer, a full
    stack.

  **Not found:** a use after `free`; an index past the end of what `malloc` gave, or through a
  pointer into a global array; the read of an uninitialised variable, beyond clang's warnings;
  `free` of an address inside a block; in C++ an iterator that is no longer valid; a write to a
  string literal (WebAssembly has no read-only memory); an address that nothing gave out but that
  lies in the memory, such as 16. AddressSanitizer finds most of them, but has no runtime for WASI;
  clang's `local-bounds` does nothing without optimization.
- **A 32-bit program:** `long`, `size_t` and pointers have 4 bytes, `long long` 8. The WASI SDK has
  no 64-bit library.
- **How deep calls may nest** is the browser's to say. A function of one `int` reaches 5,000 calls
  and not 10,000 in Chromium, 10,000 and not 20,000 in Firefox, 20,000 to 40,000 in WebKit; a native
  program 100,000. The message names the causes: a recursion without an end, one too deep for the
  browser, and local variables larger than the program's stack, 8 MB as on Linux.
- **What would end a program without a word** has a message. The linker's errors stand where the
  code first uses what is missing (`linker.ts`: lld knows the name, LLVM's IR the line). A text
  without `main` says so, and `main` may take the environment (`runtime/main.c`). A `main` that
  returns nothing or has one parameter runs as a native program; here nothing can call it, and an
  error says so. A wait for another thread that would never end says that there are none
  (`runtime/library.c`): of a mutex, a condition variable, `std::future`, `std::atomic`, a
  semaphore, a latch and a barrier.
- **Output comes at once,** line by line; only a program that prints more than 200 lines at a time
  has them collected, every 40 ms (`languages/print.ts`). So what it printed before an endless loop
  is shown, but for a line without its end, also after `fflush`: only whole lines are sent.
  **Amended 2026-12-25 (L75).** The framework's `print()` sends it: a line without its end is shown too
  once the program flushes it, and it is after 500 writes at a time that they are collected.
- **Templates and `constexpr` functions** nest 256 deep, in the editor and in a run. clang allows
  1024 and 512, and fills the browser's stack before that: by the form of the code, clangd from 400
  on, and a clang that has just started, whose code is still the slow kind, from 200 on in Chromium
  and from 400 in Firefox. So a template without its base case is an error of clang's at its place,
  with a limit that is true everywhere. A run that clang does not survive even so is looked at again
  with 100, for the place; its message then says "nested too deeply for clang in this browser",
  without a number. Valid code is an error too where a template is deeper than 256 or a constant
  needs `constexpr` calls 257 to 512 deep, though a warm browser would compile some.
- **Exceptions** and `longjmp` are WebAssembly's own, in their final form (`exnref`, a probe). An
  exception nobody catches ends the program with libc++abi's words (`runtime/start.cpp`): the
  SDK's libc++abi says nothing.
- **Editor: clangd,** LLVM's language server (`clangd.ts`, `adapter.ts`): clang's diagnostics with
  their notes and fixes, hover, completion, signature help, inlay hints, definitions, references,
  rename, formatting, folding, semantic colours. It waits for its next message by JSPI, a probe. Off
  are clang-tidy, and its index of the whole standard library, which takes it 20 s even as a native
  program: it completes the names of what a text includes. A text that is too much for it ends it, a
  sum of some thousand terms, say: another clangd starts in the same worker, with one diagnostic on
  that text until it changes. The page's other editors and runs go on.
  **Amended 2026-12-27.** A rename, a definition and the references are about one playground and the files beside its
  code. clangd has one index for the page's documents, so the adapter leaves the others out of the answers.
- **Without JSPI, clang.** The second variant is the compiler itself: diagnostics and quick fixes;
  hover, completion and signature help from its code completion (`-code-completion-at`). It
  `lacks` the rest, and is no faster.
- **Outputs,** each on its own: the run (clang's messages, then the program's text and why it
  ended), clang's messages alone, the WebAssembly and LLVM's IR of the reader's functions (each
  line linked to its source, the library's functions counted, not shown, the optimization a
  choice), and the preprocessed source. They follow the text in C and wait for the reader in C++.
- **Hidden lines.** A page's setup and prelude are files of their own to clang (`#line`), so every
  text of an output counts the reader's lines. The editor's messages have no line numbers, since a
  language server is not told of hidden lines: a note quotes the line it is about.
  **Amended 2026-12-29 (L93).** A note is a place that the page leads to, with the line as the reader counts it.
- **Input.** `stdin` and `argv`, as any program reads them (L15).
- **Sizes,** compressed: 20.2 MB for C and 44.5 MB for C++. clang and lld are 13.4 MB of it (63 MB
  as they are), clangd 6.3 MB (32 MB), and in C++ the modules `std` and `std.compat` 22.6 MB. The
  modules are marked `lazy`, for the few texts that import them, but the framework loads every file
  of a worker at its start: once it does not, C++ starts with 21.9 MB. clang's reduced form of the
  modules is only 2 % smaller, and compiling them in the browser takes 10 s of a desktop processor.
  `wasm-opt -Os` would take 7 % off clang, and makes the first check slower: not used.
- **Times** in seconds, in Chromium, Firefox and WebKit. The first two had half a core, WebKit no
  limit; the load was 80 to 115 on 16 cores. The run is of the example "Squares", which in C++
  includes `<print>` and `<ranges>`; the editor holds another example.

  | | C | C++ |
  |---|---|---|
  | start of both workers | 3.6, 8.6, 9.0 | 4.4, 8.9, 16 |
  | first run | 1.2, 0.3, 0.9 | 28, 18, 34 |
  | run after a change | 0.3, 0.2, 0.3 | 4.3, 4.9, 10 |
  | first error shown, start included | 5.2, 8.6, 16 | 16, 18, 37 |
  | error shown after a change | 1.4, 1.1, 2.9 | 1.4, 1.6, 2.9 |
  | completion | 0.5, 0.6, 1.8 | 0.7, 0.8, 1.4 |

  So a run may take 60 s in C and 90 s in C++.

- **Missing.**
  - Threads: `std::thread` fails with "Not supported".
  - AddressSanitizer and the sanitizer's `vptr` and `function` checks (no runtime for WASI; a call
    through a pointer of another type traps by itself).
  - A file system that outlives the run, file permissions, the network, assembly and debugging.
  - `<stdbit.h>`, which neither clang nor musl has. `expl` and `powl` have a `double`'s digits.
  - Locales and time zones: a program may set any locale, and nothing changes; the time is UTC.
  - In C++ templates deeper than 256, and constants from `constexpr` calls 257 to 512 deep.
  - In C++ `__COUNTER__` starts again after the `#include`s, which are precompiled. In the editor a
    hover on `__LINE__` counts a page's hidden lines, of which clangd is not told; the run does not.
  - A Markdown fence cannot say `c++`: the framework's names take no `+`, so it is `cpp`, `cxx` or
    `cplusplus`.

Checked by `<id>-conformance`, `<id>-input` and `<id>-behaviour` (how a failing
program says why, each output, `import std`, and the editor with each variant), the unit tests
beside the code, and a spec for each language in three browsers.

### L35. Small languages: WebAssembly's text format, jq, Forth (2026-12-21)

Each run sends what it prints in whole lines (`languages/print.ts`). The first 200 lines go out at
once, and one more for each 40 ms after that; the others wait for the next one that may go, or for
the program's end. So a program that prints and then never ends has shown its lines, but for the
last ones of a longer burst and a line it did not finish.

**Amended 2026-12-25 (L75).** `languages/print.ts` is gone. The framework's `print()` sends each write as it
comes, the first 500 at once and later ones every 40 ms, so an unfinished line is shown too.

**WebAssembly (`wat`).** The text format, WebAssembly 3.0, checked by wasm-tools and run by the
browser's own engine.

- **Whose build.** wasm-tools 1.264.0, the Bytecode Alliance's, whose crates run in the browser in
  its own playground. Preferred to WABT 1.0.42: newer, all of WebAssembly 3.0, and errors that name
  what they expected. The crate here (`languages/wat/compiler`) only calls `wast` (parse and
  encode), `wasmparser` (validate) and `wasmprinter`, through wasm-bindgen; no patch.
- **Places.** A parse error has its place in the text. A validation error has an offset in the
  binary: `wast` keeps each instruction's span, and `places.rs` pairs it with the offset, so the
  error is at its instruction. One error a function, so two wrong functions show both.
- **The run** instantiates the module, which runs its `start` function, then calls `main`, or
  else `_start`, or without either every exported function that takes no arguments. `argv` is one
  call instead, `fib 10`, as `wasmtime --invoke` takes it. What the module prints is text. What
  the calls return, and the exported globals after them, is a table (export, type, value), a kind
  of its own beside the text. JavaScript cannot hold a vector or an exception: the table says so
  for a function that returns one, which is not called, and for such a global.
- **Two imports, both to print:** `"console" "log"` takes any arguments and prints them on a
  line, each in its own type; `"console" "write"` takes an offset and a length in the memory
  exported as `memory`. Another import is an error at its line that lists the two. WASI is not
  given: its interface assumes files and a process, and a module written by hand needs one function
  to print.
- **Traps** have the names the standard's own tests give them, whatever the engine says, the
  functions they passed, and a diagnostic at the instruction. A line is counted from the reader's
  code, and one of a hidden setup or prelude is named as such. Where an engine has one message
  for two traps, and the instruction does not decide, both are named: V8's for a conversion of NaN
  and of a number out of range. WebKit's stack gives no offset, so there it is at the function.
  Playwright's headless Chromium has no handler for memory faults: a memory trap ends its page
  (Chromium itself reports it), so the browser spec leaves that one to the check under Node.js.
  **Amended 2026-12-25 (L76).** The specs run in Chromium itself, and that trap is among them.
- **The binary** is a second output, made as the text changes: a code item of bytes, eight a
  line, with each section, item and instruction in words, each linked to its text.
- **Hover and completion** read the standard's own table of instructions
  (`index-instructions.py` at the tag `wg-3.0`: name, type, opcode, edition; the W3C Software and
  Document licence, whose text the package carries). The line on what each does is this
  package's (`summaries.ts`); the build fails if one has none.
- **Left out.** Components (`(component …)`: a browser does not run them), threads (shared
  memory needs isolation a page does not have) and wasm-tools' `wast` test scripts.

0.32 MB to download, 0.38 MB on disk. Load, start and first run in Chromium, Firefox and WebKit:
0.4, 0.7 and 0.3 s (16 cores, load 50), 0.3, 0.6 and 0.6 s at half a core (load 60). A run after
that takes milliseconds, so `timeoutMs` is 10 s for the module's own work.

**jq (`jq`).** jq 1.8.2, the current release: its own command, built from its C sources.

- **Whose build.** Emscripten's, with the recipe of jq-wasm (MIT), the build that jq's own
  playground runs: jq's `configure` and `make` under Emscripten, Oniguruma from jq's tarball.
  `configure` is told that the C library has no `strptime`, so jq compiles its own copy of
  NetBSD's: musl's passes over `%s`, `%j` and `%U` without a word. That copy reads `%D` as year,
  month, day where C and POSIX say month, day, year: a patch of one line, the only one. Here the
  module is standalone, as Lua's (D45), so it needs no JavaScript glue; its `main.c` is included
  whole by `playground.c`, which keeps the messages of a filter that does not compile apart from
  what a filter prints, and adds a function that compiles one and runs nothing, for the editor.
- **The run** is the command `jq`: the document is the filter, the reader's input is its standard
  input, and the reader's arguments are its options, all of them as jq reads them (`-r`, `-s`,
  `-c`, `--arg name value`). The results are one text, as jq prints them, coloured as on a
  terminal (`-M` for none). A module, a file or an environment there is not.
- **No input.** jq runs a filter once for each value of its input, so with none it would print
  nothing. Here the input is then `null`: a filter that holds its data runs as it stands. Where
  it ends well with no result but null, a note says why.
- **Errors.** A filter that does not compile has jq's message at its place, in the editor and
  after a run. Its lines are counted from the reader's code, and a line of a hidden setup or
  prelude is named as one; only `$__loc__`, which the filter itself reads, counts those too. An
  error while the filter runs has no place: jq says where in the input it was. A variable that nothing defines is a warning in the editor, since `--arg` may.
- **Input of an example.** The manifest gives it, `stdin` as a file's path and `argv` as words, from
  `input.stdin` beside the example. The demo site reads the manifest too.
- **Hover and completion.** The functions are those the built jq names (`builtins`); a line on
  each is this package's (`builtins.ts`), and the build fails if one has none. `gamma` is left
  out: jq names it, but musl has no such function, so a call is an error. jq's manual is under
  CC-BY-3.0, which rule 7 does not allow, so nothing of it is used.
- **Licences.** jq is MIT. Two parts of it needed the author's yes (2026-12-21), given for code
  inside a bundled toolchain: `dtoa` (David M. Gay's number conversion) and `ICU` (decNumber,
  which keeps the digits of a long number). Both are in the package's `license`, and jq's
  notice, which holds their texts, is beside the module.

302 kB to download, 350 kB on disk. Load, start and first run in Chromium, Firefox and WebKit:
0.3, 0.6 and 0.3 s (16 cores, load 55), 0.4, 0.5 and 0.5 s at half a core (load 60). `timeoutMs`
is 10 s, for the filter's own work.

**Forth (`forth`).** Gforth 1.0.2, the GNU project's Forth (**amended** by L87: it was 1.0.0): an engine in C,
and an image with every word that Gforth writes in Forth, compiled.

- **Whose build.** Emscripten's, of Gforth's release. Gforth is made to be ported: for a machine it
  does not know, `configure` builds an engine in plain C. The image is made as Gforth makes its
  own, by the engine itself under Node.js, from the kernel image that is in the release, as in
  every build of Gforth.
- **Preferred to pForth 2.2.0**, a small Forth in C. pForth has no word lists, no `{:` and no
  `PARSE-NAME`, and it goes on without a word after an `IF` without `THEN` or a number too large
  for a cell. It is 0.12 MB to Gforth's 0.48 and about 1.5 times as fast. **And to WAForth
  0.20.1**, a Forth in WebAssembly, which compiles an `IF` inside `BEGIN … UNTIL` wrong, and lacks
  floats, `CASE`, locals and files.
- **What is right.** Gforth's own tests, all of them, and the standard's (forth2012-test-suite
  0.13.4) but two of `SUBSTITUTE` with an empty text, which fail in a native Gforth too. Both are
  checks here (`forth-own-tests`, `forth-standard-tests`).
- **The patch** (`gforth.patch`, GPL-3.0-or-later, about 150 lines). Gforth finds a stack that is
  empty or full, and an address that is none, by pages that the system protects around each. In
  WebAssembly there are none: `+` on an empty stack would add what lies there, and `0 @` would be
  0. So most of the patch looks where the system would:

  | Part | What it does |
  |---|---|
  | `READ`, `READ_F` (`engine.c`) | a primitive looks at the deepest item it takes from the data stack or the floats, and at each it takes from the return stack |
  | `PICKED` (`prim.i`) | the same for `PICK`, `RPICK` and `FPICK`, whose depth is known only as they run |
  | `CHECK_STACKS` (`threaded.h`) | at each branch and call: whether one of the four stacks is full |
  | `AT` (`prim.i`) | what reads or writes at an address looks whether that is below the module's data. The module is linked with its first megabyte empty (`-sGLOBAL_BASE`), so a number is seldom an address |
  | `gforth_segv` (`signals.c`) | gives the address to Gforth's own handler of a memory fault, which says which stack it was and throws the standard's number. After 1,000 faults in a row that reach no `CATCH` the run ends as damaged |
  | `block_allocate`, `block_free`, `block_resize` (`support.c`) | a mark before each block of `ALLOCATE`, so that `FREE` and `RESIZE` refuse an address that is none, or freed already, where a C library stops the program |
  | two lines in `main.c` | the image is read, not mapped at a fixed address, as on Android |
  | one constraint in `engine.c` | clang has no `X` for a value in WebAssembly |
  | two lines in `startup.fs` | leaves out the C interface, which needs a C compiler, and the disassembler, which needs gdb |

  The same look is put around the C functions that work on a range (`MOVE`, `FILL`, `COMPARE`,
  `TYPE`, files) when the module is linked (`playground.c`); there it also refuses a range that
  ends past the memory. `page.fs` lets `,`, `C,`, `2,` and `F,` look for the dictionary's end. An
  address outside the module's memory is WebAssembly's own trap: the worker catches it and lets
  Gforth throw. With all this a program takes about 1.6 times as long.
- **What is not looked at.** An address from 1,048,576 on that is not the program's, but in the
  module's memory: `2000000 @` gives what the engine has there, where a native Gforth would stop.
  A program that writes there, or takes the interpreter's own items from the return stack, can
  break Gforth: it then stops with a message, or never ends, until the time is over.
- **A number too large for a cell** is cut, as in any Gforth. A cell has 32 bits here, 64 in most
  others, so the run warns of it, in every base, and the editor in the bases a number names. One
  from 2,147,483,648 to 4,294,967,295 fits and gets no warning: `U.` prints it as it is, `.` as the
  negative number with the same bits.
- **Text is UTF-8**, as in a Gforth with such a locale (`LANG`): `CHAR` and `XKEY` give a character,
  `KEY` a byte. Emscripten's reader of the input takes a byte from 128 on for its end;
  `playground.c` has one that does not.
- **Not there:** the C interface, threads, the library files that are not in the image (such as
  `objects.fs`), and what needs a terminal, such as `AT-XY`. **Amended** by L87: five library files are there,
  and `SEE` says of a word written in C that it is one.
- **What the image holds beside Gforth** (`page.fs`): `ACCEPT` takes a line of the input as it is,
  without the line editor, and `QUIT` ends the run, as nobody types a next line. A warning ends its
  line and shows at once, as what `~~` prints does. The image tells the worker where the reading
  ended: a word that drops its own return address can end it early, which Gforth does not say, and
  which is an error here.
- **The run** interprets the program as a file, on a new instance each time. What it prints is text;
  the stack it leaves is a table, top first, decimal and hexadecimal, and so are its floats: a
  kind of their own beside the text (**amended** by L140: they are cells). Files are in the module's memory, and gone after the run. No
  run gives up the thread, also not in `MS`, so two playgrounds, which share the worker, never
  meet; a check runs two at once.
- **Errors** are Gforth's, with the word and the calls that led there, each with its line, counted
  from the reader's code; a line of a hidden setup or prelude is named as such. An error empties
  the stacks, so then there is no table. Playwright's headless Chromium has no handler for memory
  faults, so the browser spec leaves `-1 @` to the check under Node.js. **Amended 2026-12-25 (L76).**
  The specs run in Chromium itself, `-1 @` too.
- **Input.** `KEY` and `ACCEPT` read the reader's input. After its end `ACCEPT` gets nothing,
  and `KEY` ends the program with a message.
- **Diagnostics as you type** are warnings from a scan of the text (`scan.ts`): Forth compiles by
  running, and the editor's worker never runs the program. It reports undefined words, control
  words that do not match, a definition or a comment without an end, and a number too large; where
  a program reads its own text (`PARSE`, `[IF]`), nothing. It never stops a run.
- **Hover and completion.** The build asks the image for its words. The stack effects and lines on
  371 words of the standard are this package's (`words.ts`), and the build fails if it has one
  that Gforth lacks; for 800 more they are what Gforth's source says of them (`docs.ts`).
- **Licence.** Gforth is GPL-3.0-or-later, which rule 7 allows for a bundled toolchain. The patch,
  `playground.c` and `page.fs`, which are linked with it, are under it too. The package's notice
  (`gforth.SOURCE.txt`) says where Gforth's source is, and ends with these three.

483 kB to download, of which the image is 309, and 532 kB on disk. Load, start and first run in
Chromium, Firefox and WebKit: 0.3, 0.6 and 0.3 s (16 cores, load 41), 0.3, 0.4 and 0.5 s at half a
core (load 40). `timeoutMs` is 10 s, for the program's own work.

### L36. PHP 8.6 on php.net's own way to the browser (2026-12-22)

The PHP package runs PHP 8.6.1, the newest release, built from php.net's tarball with
Emscripten as php.net builds PHP for its manual, whose "Run code" button runs the examples in the
reader's browser.

- **Whose build.** php.net's: `public/js/php-web.wasm` in `php/web-php`, kept by a PHP release
  manager and moved with the releases (8.4.4, 8.5.0, 8.5.12, 8.6.0). Known, read from the
  configure line inside that 8.6.0 binary: the static embed library, `--disable-all` with libxml,
  SimpleXML, xml, xmlreader, xmlwriter, DOM, mbstring, tokenizer, calendar and ctype, no
  assembler for fibers and no PCRE JIT. Inferred, as no script for it is published: that it
  follows the recipe it started from (`soyuka/php-wasm`, MIT and Apache-2.0, named in web-php's
  pull request 1097), which patches nothing in PHP and turns PHP's allocator off
  (`USE_ZEND_ALLOC=0`). This package takes those options, that setting, and from the recipe
  bcmath, filter and PDO with SQLite; and it adds session and iconv (with GNU libiconv), which
  PHP builds unless told not to. Neither project's code is in the package.
- **Not taken.** WordPress Playground's php-wasm: GPL-2.0-or-later, which rule 7 does not name;
  PHP 8.5 at the newest; and patches to PHP's streams and process functions for each version.
  php.net's binary itself: it evaluates a string, with no arguments, no standard input and no
  place for a message.
- **No patch.** PHP's sources are as released. One C file of the package's, linked beside them
  (`languages/php/playground.c`), calls PHP 8.6's `do_php_cli()`, the command line as a library
  call, and records each message with its line, and the token of a syntax error. It gives
  `readline()` over STDIN, since PHP's needs a terminal library. And it defines a few C library
  functions where Emscripten's are missing or wrong for PHP: local time is UTC, for SQLite too, as
  PHP's own dates are, and not the reader's; no name has an address and no socket opens, where
  Emscripten invents both, so that PHP says it cannot connect; a protocol it does not know is no
  JavaScript error; `chown()` fails and `flock()` keeps one handle's lock from another, where
  Emscripten says yes to both and does nothing. A wait for a lock that the program itself holds
  would never end: it gives `false` with a warning.
- **What a page cannot answer.** Emscripten fills such functions with invented values. Here each
  warns in plain words and gives the value PHP documents for a failure: `getrusage()`,
  `sys_getloadavg()`, `disk_free_space()`, `disk_total_space()`, `getservbyname()`,
  `getservbyport()`, `gethostbyname()`, `gethostbynamel()`, `gethostbyaddr()` and `proc_nice()`;
  `syslog()` warns too, and gives its only value, `true`. `set_time_limit()` and
  `ini_set('max_execution_time', …)` give `false`. `new Fiber` and `memory_get_peak_usage()` have
  no value for a failure and throw an error: a fiber switches C stacks, which WebAssembly cannot
  do, and the allocator below never notes the peak, for which PHP would say 0.
- **Harmless ones that stay**, from a look at each of the 944 functions: `getmypid()` is 42,
  `gethostname()` "emscripten", `php_uname()` names Emscripten, the owner of a file and of the
  program is number 0 and `get_current_user()` empty, `getenv()` holds Emscripten's `USER`, `HOME`
  and `_`, `PHP_BINARY` is empty, `openlog()` and `closelog()` do nothing, `link()` always fails
  ("Too many links"), and `strptime()`, deprecated, reads no name of a time zone.
  `sys_get_temp_dir()`, `memory_get_usage()`, `umask()`, `chmod()` and `sleep()` are right.
- **`setlocale()`** says yes to every name in Emscripten's C library, which has one locale. Here it
  gives `false` for every name but `C`, `POSIX` and `C.UTF-8`, as PHP does for a locale that is not
  installed. Numbers and sorting are the same for every reader.
- **`iconv()`** is GNU libiconv 1.19, its library alone, from GNU's tarball and unpatched; libxml2
  uses it too. The C library's own converters write `*` in silence for a character the target has
  not, and know neither `//TRANSLIT`, which many programs use to get plain letters, nor
  `//IGNORE`. It adds 383 kB to a compressed `php.wasm` of 2.87 MB, nearly all of it tables. PHP
  on Linux mostly has glibc's converters, which differ in small things. `//TRANSLIT` writes an
  accent as a sign of its own here (`café` gives `caf'e`, there `cafe`), and gives `false` with
  PHP's notice for a character it cannot write otherwise, there `?`. `UTF-16` and `UTF-32` are
  big-endian here and little-endian there, both with a byte order mark. The names `UTF8` (without
  its hyphen), `UNICODE` and `CP437` are not known here, which PHP says.
- **64-bit integers.** Emscripten's own `-sMEMORY64=2` compiles PHP and its libraries for a 64-bit
  machine (`long`, `size_t` and pointers of 8 bytes, a kind of target PHP supports), and Binaryen
  then lowers the module to the 32-bit memory every engine has. `PHP_INT_MAX` is so what it is on
  the reader's own machine. Two other ways were built and not taken. A plain 32-bit build has
  32-bit integers. The define `_LP64` gives 64-bit integers over a 32-bit `size_t`, a mix PHP does
  not support, and is wrong without a word: 13,579 of PHP's tests pass on it, and still
  `number_format(15150, -2)` gives 0, `substr('x', PHP_INT_MIN)` is empty and `SplFixedArray` takes
  2^61 elements. The cost against 32 bits is 7% of `php.wasm` (11.3 MB against 10.6 before session
  and iconv; compressed 2.85 against 2.75) and no speed that can be measured (a loop of strings,
  calls and objects under Node: the fastest of 32 runs took 0.20 s against 0.25 s, the median 0.61
  s against 0.51 s, on a busy machine). Of 14,578 of PHP's tests, before session and iconv were
  added, the 32-bit build passed 13,525 and this one 13,643.
- **PHP's own tests** are the check `php-tests`: 15,345 of them, from the release's source, under
  Node.js with a stack as small as Chromium's: the language, every extension built, and the
  standard library but for its directories `file`, `streams`, `poll`, `network`, `dns`, `http` and
  `mail`, which are about a system's disk, sockets and processes. 14,362 pass, 733 are skipped and
  250 fail. `languages/php/phpt.known` lists by cause each that fails and each that asks to be
  skipped, with the text a failing one must print where its cause has one, "Fibers are not
  available" among them. The check fails when a test does anything else, also when a listed one
  passes. It takes about 320 s of processor time on four threads. Six tests are listed and not
  run: five of PHP's time limit would never end here (the page's own limit ends a run), and one
  takes too long.
- **Against a native PHP** 8.6.1 of the same options and under the same rules, where 14,631 pass.
  207 tests pass there and fail here: 138 need a fiber, 38 another process, 8 opcache's shared
  memory, 8 the peak of memory, the processor's time, the machine's load, the disk's size or the
  system's log, 5 meet Emscripten's own error numbers, 2 a deeper stack in C, 2 a socket, 2
  `strptime()`, and one each PHP's own allocator, a mail program, a hard link and a long file
  name. 38 fail in both, and 5 are skipped there. 72 ask to be skipped here only: 32 want another
  locale, 18 PHP's check of the C stack, 8 other processes, 7 a user who is not number 0, 4
  SQLite's loadable extensions and 3 the name Linux. No test of integers, of numbers in strings,
  of serialization or of JSON is among those that pass there and fail here.
- **Allocation** is PHP's own tracked mode (`USE_ZEND_ALLOC=0` with `USE_TRACKED_ALLOC=1`), since
  Emscripten's `munmap` cannot give back a part of a mapping, which PHP's allocator asks for.
  `memory_limit` holds as elsewhere, at PHP's 128 MB: an endless recursion of PHP functions ends
  with PHP's own message.
- **The stack.** PHP's C code calls itself for each level of nested objects and arrays, when it
  frees, encodes or compiles them, and of callbacks (`array_map` within `array_map`), on the
  browser's stack. A page cannot make a worker's larger: 0.5 MB in Chromium, where PHP elsewhere
  has 8 MB. On a page just opened a chain of objects ends after about 1,400 links in Chromium,
  2,700 in Firefox and 2,300 in WebKit, nested `array_map` after 900, 1,800 and 1,900 levels,
  `json_encode` after 1,100, 2,400 and 3,400. WebKit takes several times more after some runs. A
  program that nests deeper ends with a message that says so, also where it only frees such a
  chain at its end, with all it printed shown before. A level costs three small frames (340 bytes
  in all), so other compiler flags would win little. PHP functions that call each other use no C
  stack: 32,000 levels run in all three.
- **Licences.** PHP is BSD-3-Clause from 8.6 on (its `LICENSE`, its README and its sources'
  headers), and L20's PHP-3.01 concerns PHP up to 8.5. One header, `main/php_io.h`, still names
  PHP-3.01; the file is unchanged. The licence line comes from the notices of every file the build
  compiles or includes, not only from PHP's list (`README.REDIST.BINS`), which leaves out some:
  libmbfl and libbcmath (LGPL-2.1), PCRE2 with its exception, Lexbor (Apache-2.0), timelib (MIT),
  `Zend/zend_strtod.c` (`dtoa`), `scanf.c` (`TCL`), `spprintf.c` and `snprintf.c` (`Apache-1.0`),
  `uuencode.c` and `php_open_temporary_file.c` (`BSD-4-Clause-UC`), the script that made the
  Unicode tables (`OLDAP-2.8`), `php_crypt_r.c` (`Beerware`), `ps_title.c` (`PostgreSQL`),
  `brg_endian.h` (`Brian-Gladman-3-Clause`), the calendar's date conversions
  (`LicenseRef-Scott-E-Lee`), and the parsers Bison made (GPL-3.0 with the exception that frees
  them). Beside PHP: GNU libiconv (LGPL-2.1-or-later, its notice names the source), libxml2 (MIT),
  Oniguruma (BSD-2-Clause), SQLite (blessing), Emscripten's runtime, musl and compiler-rt. The
  author allowed the unusual ones on 2026-12-21 and 2026-12-22 (rule 7). Every notice ships with
  the package. `Apache-1.0` and `BSD-4-Clause-UC` also ask that advertising which mentions their
  code credits the Apache Group and the University of California, Berkeley. "PHP" is the
  language's name here; the package is not php.net's.
- **Two workers on one module.** `lsp` compiles the text as `php -l` does and runs nothing;
  `run` is a fresh interpreter for each run, its files in memory, also when several playgrounds
  of a page run at once: an instance goes to one run only, and a run that has begun waits for
  nothing. PHP's messages go to stderr as the command line words them and to diagnostics at their
  line. HTML is shown as text. **Amended** by L68: where all that a program prints is a web page
  (`<!doctype html>` or `<html` comes first), the page is drawn too.
- **Hover and completion** read PHP's own declarations, the `*.stub.php` files of its source,
  turned into `library.json` at build time by a PHP script on the interpreter the package ships,
  which leaves out what this build has not. The text's own functions, classes and variables come
  from a scan of it: a variable's class is known when the text assigns `new C` to it or declares
  a parameter's type; nothing infers more.
- **Input.** The page's standard input is a file given whole before the run, so the build needs
  neither Asyncify nor JSPI; the arguments are `$argv[1]` on. `/dev/stdin`, `/dev/stdout` and
  `/dev/stderr` are the run's streams as well, where Emscripten's are the browser's console, and
  there is no `/dev/tty`.
- **Setup and prelude** are PHP files without a closing tag (`document.terminator` is `?>`), and the
  reader's code begins with `<?php` again. The run cuts the document at `firstLine` and gives PHP
  the hidden part as a file of its own (`/app/setup.php`, `auto_prepend_file`), so every line PHP
  names in `/app/main.php` is the reader's, in messages, traces and `__LINE__`, and the reader's
  code may begin with `declare(strict_types=1)` or `namespace`. As in any other file, what the
  setup imports with `use` holds in the setup only. The language server is not told where the
  reader's code begins, so it checks the document as one text first, where hidden code is in
  order. Only at a compile error, which a `declare` or `namespace` after hidden code is, it checks
  each part alone that `<?php` begins after a line `?>`, and tells nothing if a part does not
  parse: the document was then one text that holds such lines. So right programs stay unmarked
  (`php-input` holds fourteen texts, right and wrong), and some errors are left to the run: a
  function that the setup declares already, and after two such lines of the reader's own a late
  `namespace`, code outside a braced one, a function declared twice and a second `use` of a name.
  Its messages name no line, since the editor may show others.
- **Not there.** The network, processes, mail, fibers and timers; of the extensions a plain
  `./configure` builds, posix, fileinfo and Phar; and those that need a library: intl, curl, gd,
  openssl, zlib, gettext, gmp, sodium, zip and others.
- **Numbers.** 3.5 MB compressed (brotli) and 13.3 MB on disk; a first run fetches 3.3 MB of it
  (`php.wasm` 3.25 MB, of which GNU libiconv is 0.38). Measured on a machine with a load of
  70 to 107 on 16 cores: from the start of the workers to ready 0.5 to 1.6 s in Chromium, 1.9 to
  2.8 s in Firefox, 1.7 s in WebKit; a small run 0.03 to 0.13 s; a syntax error is marked 0.2 to
  0.3 s after it is typed. At half a core 0.9 s in Chromium and 2.5 s in Firefox to ready, and a
  run of 500,000 strings and objects under a second. `timeoutMs` is 20 s.

### L37. Go on its own toolchain, built for its js port (2026-12-22)

The Go package runs Go 1.27.5's own compiler and linker in the browser, and gopls 0.25.0, Go's
language server, as the editor. Each is built for `GOOS=js GOARCH=wasm`, a port Go itself
maintains and tests, and runs on the release's own glue, `lib/wasm/wasm_exec.js`, unmodified.

- **The build.** The release's source from go.dev (nixpkgs' `go` patches store paths into the
  library, so it only builds the toolchain), then
  `GOOS=js GOARCH=wasm go build -trimpath -ldflags='-s -w' cmd/compile cmd/link`: no patch. The
  standard library's archives are what `go list -export std` builds for the same port. An
  interpreter such as Yaegi would not be the Go a reader installs.
- **gopls, with a patch in two places.** It builds for the port as it is, but the port starts no
  process, and gopls runs the `go` command to learn about packages. `_go/gopls.patch` hands that
  command to the worker, which answers `go env`, `version`, `list` and `mod` from the build's list
  of the library (`go-command.ts`). It also skips the hash of gopls's own executable, which names
  its cache: the port has no executable to read.
- **A process in a worker.** The compiler, the linker, the program and gopls are each a process
  of the port (`process.ts`) with files in memory (`files.ts`). A process waits by returning to
  the worker's event loop, so nothing needs JSPI or `SharedArrayBuffer`. Several may wait at
  once, so each gets its own `fs` and `process` back before it goes on.
- **A run** compiles `main.go`, links it with the packages it imports, directly or not, and runs
  it: goroutines take turns on one thread. Text in the page's input field is the whole input;
  without any the reader is asked for each line. The run ends with `exit status N` as `go run` does.
  A panic or a deadlock prints Go's trace and is marked at the reader's line. The first 50 writes
  show at once, later ones every 40 ms, so of a program that then computes without end the lines of
  its last 40 ms are missing: nothing can send them while it computes. **Amended 2026-12-25 (L76).** The framework's
  `print()` counts them: 500 at once, and one more earned for each 40 ms.
- **A program that waits for ever.** The port waits for JavaScript's events where another system
  reports a deadlock, so the worker tells the runtime once nothing is left to wait for. The runtime
  hears it through `syscall/js`, which every program is therefore linked with. If a goroutine in the
  trace waits for a connection, for data on one, or for a signal, the run ends without an error and
  says that none can come from outside; if `main` waits for something else, it says at which line,
  as the fault may be there. Go elsewhere reports no deadlock in such a program: it hangs. A
  program that imports `syscall/js` is not judged.
- **One thread, and no preemption.** The port cannot interrupt a goroutine that computes, so it
  gives way to no other until it waits or calls `runtime.Gosched`: a timer of 300 ms beside a loop
  of two seconds is late, and `for !flag.Load() {}` runs to the limit, where Go elsewhere goes on.
- **Programs that run at once.** Playgrounds on one page share the worker, so a run can start while
  another waits. Each has its own memory, files, directory, streams and end. Stopping one that
  waits ends it alone; one that computes ends with the worker, and the others with it.
- **`syscall/js` reaches past Go,** to the worker's global scope, which all runs share. What a
  program sets there is removed once the last program with that import has ended. The rest stays
  until the worker restarts: a change inside an object (`Math.cbrt = 1`), and a JavaScript timer or
  listener, with the ended program's memory, though the program hears it no more. Such a program
  can also disturb the output of another playground of the same page, by posting messages as the
  worker does. Only the page's own programs and the reader's edits meet there: code from a link or
  a stored foreign text runs in an engine of its own.
- **Time zones.** The release's `lib/time/zoneinfo.zip` ships in the first pack (0.1 MB more), so
  `time.LoadLocation` finds every zone. `time.Local` is the port's own: the browser's offset of
  today, for every date, so where clocks change a date in July is an hour off in December.
- **Three outputs, each on its own.** `run`; `assembly`, the compiler's `-S` listing of the
  reader's functions, linked to their lines; `optimizer`, what `-m` says of inlining and escapes,
  at its place. The last two follow the text and use only what ships for the run. No group of
  them is offered: few readers want the three together.
- **The network.** `net/http`'s client reaches a server of the same program over Go's network in
  memory, by address or as `localhost` (the run has an `/etc/hosts`). The library uses that network
  when `process.argv0` is `node`; the worker says so. Otherwise it would call `fetch`, which the
  default frame refuses. The choice is the library's, for all of a program's requests, so on a site
  that lists origins for its frames (`sandbox.network`) Go still reaches none of them. After an
  error for an outside address the run adds that a program here has no network.
- **The editor** is all gopls offers for one file: the compiler's errors, `go vet`'s and
  staticcheck's checks, hover with documentation, completion that adds imports, signature help,
  inlay hints, definitions, references, rename, code actions, folding and `gofmt`. gopls reads the
  library's sources whole: without function bodies its checks are skipped. What it computes of
  them is filled into its own cache at build time (`cache.ts`): the first document, with `fmt`,
  then takes 1.9 s of processor time under Node.js, against 10.5 s, and a change about 0.2 s.
- **What is not there.** Modules from the network, cgo, several files, `go test`, race detection
  and threads (`GOMAXPROCS` is 1). A program without end is ended by the run's limit or Stop,
  which restart the worker.
- **Size.** 53 MB as served: the editor 16 MB (gopls 9.4, the library's sources 4.5, the cache 1.8),
  the run 37 MB (the compiler 6.9, the linker 2.3, the library's archives 28). A built site holds
  161 MB of it, since WebAssembly is stored uncompressed and compressed by the host. All of it
  loads at start: a file can be marked `lazy`, but no host acts on it yet. The archives are in four
  packs (`library.ts`: core 6.4, text 5.9, net 9.7 and the rest 6.4) and the worker asks for one when
  a program needs it, so declaring them lazy is all that is left: a program that needs core alone
  would then take 22 MB less.
- **Times**, on a machine with 16 cores that others used too (load 78 to 84 at full speed, 64 to 87
  at half a core), so upper bounds. Half a core is a CPU quota on the browser and the test's
  driver together:

  | | Chromium | Firefox | WebKit |
  |---|---|---|---|
  | both workers start | 4.2 s | 7.5 s | 12.5 s |
  | first run | 2.6 s | 1.9 s | 2.6 s |
  | next run | 0.8 s | 1.3 s | 1.7 s |
  | first hover | 1.2 s | 2.1 s | 2.8 s |
  | half a core: both workers start | 6.9 s | 10.3 s | 13.4 s |
  | half a core: first run | 10.1 s | 2.6 s | 5.6 s |
  | half a core: next run | 2.9 s | 1.5 s | 2.4 s |
  | half a core: first run, with `net/http` | 17.9 s | 7.9 s | 15.7 s |
  | half a core: `assembly` first, with `net/http` | 13.5 s | 3.3 s | 10.0 s |
  | half a core: `optimizer` first, with `net/http` | 14.3 s | 3.1 s | 9.1 s |

  The limits are at least twice the slowest: 60 s for the run, 40 s for the other two outputs.
- **Memory.** Go needs about 1 GB, so a phone may not hold it. All of Chromium's processes together
  (proportional set size, the mean of three), where the page alone takes 0.1 GB: 0.9 GB with both
  workers started, 1.0 GB after the first run, 1.2 GB after a run with `net/http` and a hover.
  gopls runs with `GOGC=30`, without which the last figure is 1.3 GB, and is no slower for it.
  Taking the other processors out of the compiler's and the linker's tables was tried and left out:
  it saves 0.4 MB of the download and no memory that shows, as the compiler's `ssa` package names
  each of them too. A program can grow to 4 GB, the most a WebAssembly memory holds, before Go's
  own `out of memory`. What a reader sees if the browser ends the tab first is not known.
- **The check `remote-sources`** now counts `go`, as `logic`, only as a quoted id: it is an
  English word.
- **Licences.** Go, its library and gopls are BSD-3-Clause; what gopls is linked with is
  BSD-3-Clause, MIT and Apache-2.0, listed in `gopls.LICENSES.txt`: gopls's own list, and three
  notices it leaves out. The patch is under Go's licence (`REUSE.toml`).

Checked by `go-conformance`, `go-behaviour`, the unit tests of `library.ts` and
`messages.ts` and the spec in three browsers.

### L38. Java on OpenJDK's javac and TeaVM, in one WebAssembly module (2026-12-21)

The Java package runs `javac` itself in the browser: `konsoletyper/teavm-javac` (Apache-2.0), by
TeaVM's own author, compiles OpenJDK 25's javac and TeaVM's compiler with TeaVM to one
WasmGC module. It is what TeaVM's playground runs. The package builds it from its source with its
own Gradle recipe (`_java/compiler.nix`), and adds the workers.

- **Java 25, not 27.** Rule 6 asks for the newest. The recipe takes OpenJDK 25, the newest
  long-term release, and its changes to javac and its class library are matched to that version.
  Matching them to a newer one is that project's work, not this repository's (L47), and was not
  tried. The package moves when teavm-javac does.
- **Patches of teavm-javac,** each for something a program needs and does not get:
  - `stdin.patch`: TeaVM's `System.in` always fails and its `IO` has no `readln`. One class reads
    `System.in` through two imports beside the console's own, and `IO` gets its two `readln`.
  - `patterns.patch`: javac fails on a switch with two patterns of one record that has a primitive
    component, and on an enum constant among patterns. TeaVM links both; three classes that javac
    names for them were not in the library it reads, and are now, as stubs.
  - `messages.patch`: one line. TeaVM's errors came with their places unfilled (`Method {{m0}} was
    not found`).
  - `library.patch`: the wiring of the patches of TeaVM and of OpenJDK's classes (below). Of
    TeaVM's source, as published beside its jars, only the changed files are compiled. It also
    adds a few classes that the class libraries name and lacked, and takes TeaVM's browser API
    out, whose `File` stood beside Java's, and which has no page here.
  - One expression of the JavaScript runtime (`languages/java/build.ts`): it compiled a program in the
    browser's other threads, where WebKit now and then loses it (`languages/program-module.ts`); of 200
    programs one after the other in a page, two stood still.

  None is sent upstream yet, nor are those of TeaVM: they are the author's to send.
- **TeaVM 0.17.1 instead of the recipe's 0.17.0** (2026-12-27), one line that the build changes. 0.17.0 compiled a
  loop with some exits, `instanceof` of a `null` and a wait in one branch of an `if` wrongly, or to an invalid
  module. `waiting-branches` went with it, and a part of `try-blocks`.
  A second thread that meets a lock now waits for it, where 0.17.0 ended it with an exception. By itself that also
  stopped a program with a thread and a collection that locks, for which 0.17.1 lacks TeaVM's own later mends: `waits`
  brings them.
- **Patches of TeaVM** (2026-12-22): 32 in `_java/library`, 566 lines of code added, 87 of
  them TeaVM's own, of its next version (`waits`, 2026-12-27). They mend
  what gave an ordinary program a wrong result without a word, the words of the errors a beginner
  meets first, and what a line or two make work; the rest is refused with a plain message, or
  named below. Each says at its top what goes wrong without it, and applies alone, so that it can
  go when TeaVM has it. The gravest were in TeaVM's compiler (`catch-values`, `try-blocks`,
  `null-values`): after an exception that was caught, a variable had the value the exception
  should have prevented. The largest is `streams`, of 61 lines. All are written from Java's
  documentation and from what the JDK's `java` was seen to do, never from OpenJDK's source:
  TeaVM's library is Apache-2.0 and stays so.
- **OpenJDK's own classes where they fit** (2026-12-22). Four readings each found new faults in
  TeaVM's collections: `headMap(3).clear()` of a `TreeMap` emptied more than the view, a
  `PriorityQueue` gave a wrong order after `remove`. So 68 files of OpenJDK, unchanged, stand in for
  TeaVM's: the collections of `java.util` with their interfaces and views, `Optional`, the
  statistics, `Collectors`, and the reading and printing of a `double`. TeaVM's compiler takes
  `java.util.X` from the class path where its library has no class for it.
  - `_java/openjdk.sha256` lists them, and the build fails on a file with another hash. The
    package's notice names them; their source is in `javac-source.tar.xz`. `_java/openjdk` has
    seven stubs of what they call inside the JDK, a few lines each.
  - Not taken: `ConcurrentHashMap`, which needs the JDK's `Unsafe`; the regular expressions, which
    TeaVM's compiler knows by name; `java.math`; `BitSet` and `EnumSet`.
  - In Node.js, no slower than TeaVM's or faster (a `HashMap` and an `ArrayList` as fast, a
    `TreeMap` filled and asked in 60% of the time, a `double` printed in a third and read in a
    sixth), but for a walk over a `TreeMap`'s entries: 4.5 ms for 2.6 at 210,000 entries. "Hello,
    world" is as large as before (15 KB).
  - The module's own javac and TeaVM keep TeaVM's collections.
- **A program has all of Java's checks, the compilers one** (2026-12-22). TeaVM's `strict` puts a
  check before each use of an array, an object, a cast and a division. A program is linked with
  it: without it a wrong index or a null ends the program and cannot be caught, and a wrong cast
  can pass. That makes a program of loops 48 KB for 41, and no slower. The module that holds
  javac and TeaVM is built without it, as its recipe has it: of the exceptions that the two catch
  there, only one comes from a check in the page, javac's for `10 / 0` between constants, so the
  check of divisions is in it (`division`). With all of them the module was 1.1 MB larger, 0.14
  MB of the download, and the first run took 2.1 s for 1.5 in Chromium, 2.7 for 2.0 in Firefox
  and 2.4 for 1.9 in WebKit (medians of three pages, at a load of 29 to 36). A check that is
  missed after all traps, which the worker meets as it does V8's error (below).
- **An optimization is off** (`catch-values`). TeaVM's value numbering and its moving of code out
  of loops both put a variable's new value before the call that throws. Value numbering now
  leaves alone a variable that a handler sees: without it at all, the module of a loop-heavy
  program was 33% larger, and slower to link. Moving code out of loops is off, since the
  browsers' compilers do it too: the module had the same size, and six programs of loops ran as
  fast in three browsers.
- **What still differs from Java.** `java-results` runs one set of programs here and with the JDK's
  `java`; its `known.java` has a line for most differences that a program can print, and fails when
  one is gone.
  - *In TeaVM's code generator, not ours to change:* a class is initialized before its superclass;
    a class whose initializer failed throws that exception itself, for an
    `ExceptionInInitializerError`, and can then be used; an array takes an element of another type,
    for an `ArrayStoreException`. None shows in javac's class files cheaply enough to warn of it.
  - *Ends the program and cannot be caught:* a stack that runs over, an array of negative length
    (one that is not used does nothing), `System.arraycopy` between arrays of different types,
    `Integer.divideUnsigned` by zero.
  - *Refused, though right:* a program for which TeaVM makes an invalid module, or fails itself. It
    gets one sentence that says so. One is known: a class with more than about 60 superclasses,
    which WebAssembly does not allow.
  - *Refused with a message:* `Timer`, daemon threads, and `%e`, `%g`, `%a` and `%t` in a format.
  - *Order,* where Java promises none: `ConcurrentHashMap`, `Properties`.
  - *Regular expressions* are Apache Harmony's: `\b` and `(?U)\w` take `é` otherwise; `\R`, `\h` and
    `x{2}{3}` are refused; `(a*)*+` never ends and `(?:a*)*b` overflows the stack.
  - *Silent, in streams:* `count()` runs `peek` where Java need not, and skips a `map` after a
    `filter`; `sorted()` runs what stands before it at once, not at the end; a stream of `int`,
    `long` or `double` can be used twice; `limit(-1)`, `skip(-1)` and a function or a stream that
    is null are accepted; `findFirst()` passes over a null, and a `reduce` whose function returns
    null is empty; the average of `long`s whose sum does not fit in one; no stream is parallel,
    and a `Spliterator` does not know its size.
  - *Silent, in numbers:* a seeded `Random` gives other numbers for `nextLong` with a bound,
    `nextGaussian` with a mean, and a `BigInteger` made from it; the last digit of
    `BigInteger.doubleValue()` and of `Math`'s functions (`log`, `sin`, `cbrt`);
    `Math.IEEEremainder` with a quotient beyond 2^53, `Math.scalb` with an exponent near -2^31; a
    radix outside 2 to 36.
  - *Silent, in text:* `ß` in upper case; `split("")` keeps an emoji whole, where Java splits it
    in two; `DecimalFormat` with a pattern such as `##0.##E0`; flags of a format that Java
    refuses (`%0d` without a width); numbers and names of any locale but English, and the short
    names of time zones; `Date.toString()`; `Character`'s tables, which are of an older Unicode,
    right for Latin and Greek letters; `StringBuilder.setLength(-1)` and `offsetByCodePoints`
    from a place outside; `Scanner.findInLine` with a pattern that also matches nothing, at the
    end; the surrogates of what is none.
  - *Silent, else:* an empty range outside an array, as in `Arrays.fill(a, 9, 9, 0)`, and a range
    of `Arrays.binarySearch` that ends outside; a `LinkedBlockingDeque` is a `LinkedList`, so it
    takes null, `remove(1)` takes out the element at that place, and a change while it is walked
    throws; `ConcurrentHashMap` with a negative capacity; `Thread.sleep(-1)` and
    `setPriority(11)`; `BitSet.size()`; `getDeclaredMethods` and `getDeclaredFields`, which are
    empty; `UUID.fromString` of a wrong text; the class names of the library's own objects; a
    class that lacks `Externalizable`'s methods compiles; a program whose threads all wait for
    each other ends.
  - *Another exception or other words:* a null has no explanation, `addExact` no "integer
    overflow", an interrupted `sleep` no "sleep interrupted", a missing file no name in
    `java.io`'s exceptions. A place outside a `String` or `StringBuilder` can give a plain
    `IndexOutOfBoundsException`, a format with an argument too few an index error, a charset that
    there is not another name. A wrong regular expression, a wrong radix and `Long.parseLong`
    have other words. `os.name` is TeaVM. The program's own `printStackTrace` shows no suppressed
    exception and does not end on causes that go in a circle.
  - *Missing, beside the list of the class library below:* `Thread.getState`,
    `UUID.nameUUIDFromBytes`, `HexFormat`, `SplittableRandom`, `String.indent`,
    `StringBuilder.repeat`, `Class.isRecord`, a `PrintWriter` made from a file's name;
    `Long.hashCode(long)`, `Arrays.compare`, `Stream.ofNullable`, `Matcher.results`,
    `Matcher.replaceAll` with a function, `Character.getName`, `BigDecimal.sqrt`;
    `ConcurrentLinkedQueue`, `LinkedBlockingQueue`, `PriorityBlockingQueue` and the
    `ConcurrentSkipList` classes.
- **`Scanner`** (2026-12-22) is not in TeaVM's library. Apache Harmony's (Apache-2.0) is added to
  it, with `InputMismatchException`: two files in `_java/classlib`, each saying what was changed,
  so that on 1600 sequences of calls its tokens, lines and kinds of exception are OpenJDK 25's,
  except that `nextInt` refuses digits other than 0 to 9. Not there: the constructors from a
  channel or a `Path`, `reset`, `tokens` and `findAll`. It reads numbers as English writes them:
  the library's `DecimalFormat`, which Harmony's asks, made a program half as large again. A
  program with a `Scanner` is about 230 KB larger, made in the page, and the download 15 KB.
- **Input during a run** (the framework's D97). Where the reader's input text is empty, a read of
  `System.in` asks the reader for a line and waits for it. The read sleeps as any of TeaVM's
  threads does, so no JSPI is needed and every browser can. The typed line is printed where the
  program asked, as a terminal shows it. A text is the whole input, as from a file.
- **Licences.** javac and OpenJDK's classes are GPL-2.0-only WITH Classpath-exception-2.0. They are
  linked with TeaVM (Apache-2.0), which GPL-2.0 alone does not allow and the exception does. So the
  build fails on a source file of theirs whose header does not grant it, and the package carries
  their complete source, with the recipe and the patches (`javac-source.tar.xz`, 1.4 MB, which no
  page loads). The recipe replaces six method bodies of javac and deletes one call, as it compiles
  (`Patches.java`): annotation processing, plugins, doclint, the file manager's registration and
  late closing, and a warning on incubator modules are off. The patches here do not touch javac.
  TeaVM's own parts bring BSD-3-Clause (ASM, jzlib, threeten-bp), MPL-2.0 (Rhino, its packages
  renamed) and Unicode-3.0 (CLDR's data); JOpt Simple in javac is MIT. Each text is beside the
  files. L20 allows a toolchain under this licence shipped unmodified; this one is changed,
  compiled to another form and linked, which is a case of its own.
- **A run** is javac, TeaVM and the program's own WebAssembly module, a new instance each time. It
  ends as in Java, when all threads have ended, also after an exception in `main`. Threads are
  TeaVM's: they take turns on the worker's event loop, so a loop that waits for another thread never
  ends unless it yields (`Thread.yield()`, `Thread.onSpinWait()`) or sleeps. What a program prints goes
  to the framework's `print()` (D177) line by line, and where a program waits, also what stands on
  an unfinished line: so one that then computes without end has shown its whole lines, but for the
  last 40 ms of more than 500. The policy is `eval`: TeaVM's runtime makes its calls with
  `new Function`. Two playgrounds of a page share the worker, so their runs can overlap: each has its
  own instance, input, output and answer, the compilers take one program at a time, and Stop ends one
  run alone (`java-input` checks both), if the program sleeps or reads now and then. A loop that
  does neither keeps the worker busy: Stop then waits for the run's limit of one minute, and a run
  that another playground starts meanwhile can reach its own limit first.
- **An uncaught exception** reaches JavaScript without its class or its stack. A small class,
  compiled by the same javac beside the program (`launcher.ts`), calls `main` and prints the
  exception as `java` does, in any thread, with its causes and what they suppressed; the line in
  the document gets a diagnostic. The places come from TeaVM's deobfuscator, a file of its
  published jar, which gives one of several places where an address begins a new one: it is asked
  for the address after (`program.ts`). The frames are the program's and the library's, without
  TeaVM's own. Line numbers count from the reader's first line, and a line of the page's hidden
  code is `Hidden.java`'s (`firstLine`). A `main` that `java` does not start (a private one, or
  one that is not static in a class with no constructor it could call) is refused with the
  reason.
- **Two outputs.** `run`, with standard input and arguments, and `bytecode`: the class files as
  `javap -c -p` lists them, each instruction linked to its line. The listing is written here (no
  `javap` is in the module), and `java-bytecode` compares it with the JDK's.
- **The class library** is TeaVM's, with OpenJDK's collections. It has streams, records,
  `java.time`, text, regular expressions, `BigDecimal`, threads; `java.nio.file`, with part of
  its methods, and `java.io`'s files, in the program's memory. Not there: virtual threads, the
  executors, `CompletableFuture` and `CountDownLatch`, `java.util.concurrent.locks`, `Gatherers`,
  `HttpClient`. An import of one, or its full name, gets a sentence that this playground does not
  have it, in place of javac's `cannot find symbol`; its short name alone keeps javac's words,
  which are also those for a misspelt name. A method that TeaVM's library calls and does not have
  gets the same sentence, with the place that calls it. For a method that a class of Java's lacks
  here, javac's words are kept, since a misspelt one looks the same, and a second sentence says
  that it may be missing here only.
- **No hover, and completion of class names alone** (L93): teavm-javac gives javac's diagnostics and
  class files, and no access to its trees and types (on its roadmap).
- **V8 13.6 and 14.6 miscompile the module** (Node.js 24 and 26): once V8 has optimized it, a
  link traps, and so does each after it, on a new compiler too. It takes two optimizations
  together, and is gone without either (`--no-turboshaft-wasm-load-elimination`,
  `--no-wasm-loop-peeling`). The worker loads the module again with a custom section of four
  bytes added, since V8 keeps its code for equal bytes, and does the step once more; so the reader
  is told of a failure only when the module is new. An exception inside TeaVM, which it reports as
  an error of the program, and an invalid module count as failures. Chromium 156 and 159 and
  Firefox need none of this: there and on the JVM TeaVM makes the same bytes of the same program.
  Chromium 137 to 155 were not tried. A program made by TeaVM could meet the same error; none of
  the 100 run in Node.js 24 did.
- **Size and speed.** 4.3 MB to download (`compiler.wasm` 1.4 MB, the class library a program is
  linked with 2.7 MB), 9.7 MB on disk. Seconds in the tests' browsers at a load of 10 to 17 on 16
  cores, each the mean of two pages; in each cell the browser as it is, then held to half a core:

  | | Editor ready | First run | Next run | A larger program | With a `Scanner` |
  |---|---|---|---|---|---|
  | Chromium | 0.5, 1.7 | 1.3, 4.9 | 0.4, 1.2 | 0.9, 3.0 | 1.3, 3.9 |
  | Firefox | 1.0, 4.8 | 1.9, 5.8 | 0.4, 1.6 | 1.5, 6.5 | 2.2, 8.7 |
  | WebKit | 0.8, 4.1 | 1.3, 6.3 | 0.4, 1.7 | 1.2, 4.1 | 1.5, 4.9 |

  The slowest run seen was 30 s, in Firefox at a load of 130, so a run may take one minute
  (`timeoutMs`). 200 programs in a row in one page, each compiled anew, all ran, and the memory
  of all the browser's processes stayed level: some 0.8 GB in Chromium, 1.5 in Firefox, 1.2 in
  WebKit.
- **WebKit** gives no places in WebAssembly: an uncaught exception there has its class and message,
  and neither a stack nor a diagnostic.

Checked by `java-conformance` (a type error at its place, every example with its output, a
cancelled run), `java-input`, `java-bytecode`, `java-results`, the unit tests of
`sources.ts` and the spec in three browsers. Two scripts, for the next version of TeaVM, write
programs that `results.check.ts` compares with the JDK's `java`; no check runs them:

- `results/generate.py`: `try`, `synchronized`, loops, lambdas and waits in methods of two kinds.
  Some 60,000 were compared; each fault is mended above, and the last 16,880 did not differ.
  Those that TeaVM got wrong are in `generated.java` and `generated-handlers.java`.
- `results/library.py`: the public methods of 80 classes, asked from the JDK by reflection,
  called with values at their edges and in random sequences on one object. Before OpenJDK's
  classes and the patches that came with them, 80 of 800 programs differed. In the last run, of
  1,569 programs and 2,783 methods, 17 did, each for something above or in a call as odd (`new
  String(bytes, -1, 16, null)`). The library lacks 466 of the methods.

**Amended 2026-12-26 (L83).** `messages.patch` also gives javac's messages their short names, as `javac` prints
them. A program whose threads all wait for each other no longer ends without a word: the run says so, as an
error. What Java has and the class library lacks is said to be missing here.

### L39. Shell on Bashkit, with ShellCheck (2026-12-21)

The Shell package (`shell`, aliases `bash` and `sh`) runs scripts in Bash's language in Bashkit
0.25.0 (0.24.0 until L89), a reimplementation of Bash and the usual text tools in Rust (MIT, Everruns), and shows
ShellCheck 0.12.0's findings as the reader types. It is not GNU Bash, and its description says so.

- **Why not GNU Bash.** Bash starts every pipe, subshell and command substitution with `fork`,
  which WebAssembly has not. The builds that exist (Wasmer's) emulate processes with threads and
  `SharedArrayBuffer`, which the frame does not have; replacing `fork` would be a port of our
  own (L47).
- **Why Bashkit.** Measured against GNU Bash 5.3 and GNU's tools, by the lines each script prints:

  | | 16 everyday scripts | Bash's own test files (260) | Browser build |
  |---|---|---|---|
  | Bashkit 0.24.0 (Rust) | 9 the same, 227 of 249 lines | 118 the same, 2603 of 3662 lines | its project's own, one thread |
  | Brush 0.5.0 (Rust) | not run | 107 the same, 2432 lines (native) | experimental, without the text tools |
  | just-bash 3.6.5 (TypeScript) | 2 the same, 141 lines | 70 the same, 1761 lines | its project's own |

  Bashkit's project publishes its browser build itself, and the crate is in wide use (190,000
  downloads from crates.io, a release every few weeks).

- **The build.** Bashkit's project builds it for `wasm32-unknown-unknown` with wasm-bindgen; the
  package makes the same build from the crate, through a crate of its own
  (`languages/shell/engine`) that sets the limits, leaves commands out, streams the output and
  lists the files left. The JavaScript wasm-bindgen writes is not changed but wrapped, so that a
  stack overflow inside a microtask ends the run with a message instead of being lost.
  `bzip2`'s codec, a Rust translation of the original, is under `bzip2-1.0.6` (rule 7).
- **Two patches**, about 360 lines added. Their rule: a script gives Bash's result or says that it
  cannot, never a wrong result in silence.
  - `_shell/bashkit.patch`. Limits meant for a server of many tenants are raised, since the host
    ends a long run (`seq` stopped with an error at 100,000 lines), and a brace expansion over a
    million words is an error (`{1..20000}` stayed as written). `BASH_SOURCE` is set in the script itself; an unclosed
    `a=(` or `${x` is a syntax error; a quoted `{x}` before `>` is a word. `seq 0 0.1 0.3` reaches
    0.3, and `xargs` ends with GNU's status (123 if a command failed) and stops where GNU's does.
    An array made from another has its elements (`b=("${a[@]%.txt}")` made one of them all,
    `b=(${a[@]:0:2})` did not split), a backslash in the replacement of `"${v//a/b}"` stays one,
    `${b}` is whole in the pattern and the replacement (`${v/a/${b}}` left a `}`), and an unquoted
    `&` is the text matched, as since Bash 5.2. A `${…}` inside another or in `$((…))`, and the key
    of an associative array, is read whole (`${1:-${a[0]}}`, `$((${v//./} + 1))` and
    `${m[${f%.txt}]}` took it for empty), and what is not read is an error. The quoted text of a
    default is text, not a pattern (`x=${1:-"who?"}` gave `who\?`). `local a=("${a[@]}" x)` reads
    the array that it hides, and `{ log >&3; } 3>&1` keeps what goes to 3. `gunzip` and `bunzip2` read every file in a stream
    of several.
    Refused, where they gave a wrong result: options of `cp`, `mv`, `rm`, `mkdir`, `tar` and the
    checksum tools that were taken and ignored (`mv -n`, `cp -v`, `rm -i`), hard links, months and
    years in `date -d`, integers from 2^53 in `seq`, `numfmt --format` with `--to`.
    An option that `read`, `pwd`, `command`, `timeout` or `file` does not know is named, and every syntax
    error has a line (L89).
    `command not found` no longer advises on features of the crate, and the help of `busybox`, a
    command left out, is emptied (next point).
  - `_shell/bashkit-input.patch`. A command that reads the shell's input uses it up, and one that
    does not leaves it: `{ head -n 1; sort; } < f`, `sort` in a `while read` loop, `cat; cat`,
    `mapfile -tn 2`. `source lib < f` reads `f`. It stands alone so that an update of Bashkit it
    does not fit can go without it. Then only the commands that Bashkit lists use up the input (`read`,
    `cat`, `head`, `sort`, `grep` and more), and others leave it to be read again: `sed 1d; cat`.
- **The help texts count as GPL-3.0-or-later** (2026-12-22). Bashkit is under MIT and calls itself
  an independent implementation, but compared with the real tools' `--help`, about half the 9,500
  words of its commands' help stand in shared runs of seven words or more: nearly all of `grep`'s,
  most of `sed`'s, `make`'s and `nl`'s, and much of coreutils'. So do the usage lines of a few of
  Bash's builtins and some error messages. That is GNU's text, which its licence line cannot turn
  into MIT. The texts are in the engine's module, and `help.json`, the editor's hover, is made of
  them, so the package treats both files as GPL-3.0-or-later, which rule 7 allows a bundled
  toolchain, and says so in `shell.TEXTS.txt` (`_shell/texts.NOTICE`), with where the source is and
  whose the other texts are (jq's and uutils', MIT). Nothing repeats Bash's manual or its builtins'
  descriptions, and the editor's descriptions of builtins and keywords are this package's own. One
  text was BusyBox's, under GPL-2.0-only, which does not go with version 3: hence no `busybox`.
- **ShellCheck** is built from its release's source by GHC 9.10's own WebAssembly backend, as Agda
  is, without a patch. The editor shows its findings with their codes and offers its fixes as code
  actions. Hover and completion come from each command's own `--help`, from texts written here for
  the builtins and keywords, and from a scan of the script.
- **Two outputs.** `run` prints what the script writes, both streams in the order written, takes
  `stdin` and `argv`, and says a status other than 0. What goes to one stream in a row is one
  item that grows (`writer.ts`): `printf a; printf b` is one line. The first 50 writes go out at
  once, so that what a script prints before an endless loop is seen; more are gathered. **Amended 2026-12-25 (L76).**
  The framework's `print()` does both, and `writer.ts` is gone. The places
  of the shell's errors (warnings if the script ends with status 0) and the files the script leaves
  in its directory are items of other kinds (diagnostics, a tree) of the same run. `check` is ShellCheck's findings as an output of its own,
  for a page that wants only them.
- **Runs that overlap.** Playgrounds on one page share the worker, and while one script sleeps
  another may run. Each run has an instance of the module of its own, so they share nothing, and a
  Stop ends only its own.
- **Contained.** Files live in memory, a fresh file system for each run. No command reaches a
  network: `curl`, `wget` and Bashkit's `http` are left out, `ssh` and `/dev/tcp` do not exist.
  Commands no system has (Bashkit's `json`, `semver` and the like) are left out too, so a script
  that works here does not fail elsewhere for want of them. So is `bc`: Bashkit's computes in 64-bit
  floating point, which is wrong in silence where `bc` is exact. `$((…))` and awk remain. The
  module's memory is 1 GiB at most; a script that needs more ends with "out of memory".
- **What differs from GNU Bash**, refused aloud:
  - `$(…)` in the pattern or the replacement of `${v/a/$(date)}` and `${v#$(pwd)}`, and in a `${…}`
    inside another; there also a key that is an expansion itself (`${v:-${m[${k%.c}]}}`) and
    `${v@P}`. `$(…)` in an offset (`${v:$(f)}`) or in a subscript with an operator after it
    (`${a[$(f)]:-none}`), and `${v:+1}` in an offset. Put it in a variable first. `${v:-$(date)}`,
    `${a[$(f)]}` and `${m[$(f)]:-none}`, with `m` associative, work.
  - Such an error gives up the rest of its line, or the whole loop or function call around it, with
    `$?` 1, as Bash does for `$((1/0))`. The next line runs, also under `set -e`, so the script
    usually ends with status 0 and the mark is only a warning. Inside `$(…)`, `( … )` or a pipeline
    only that part ends. In a here-document the command still runs, with a gap in its input.
  - `read x <&3` in a loop that ends in `done 3< f` ("3: Bad file descriptor"); after `exec 3< f` it
    works.
  - Tools: no `diff -r` or `diff --label`, no `ls -S` or `ls --color`, no `split -b`, no `zcat`; an
    offset from a date only as `date -d '2026-12-24 + 1 week'`. `gunzip` and `bunzip2` refuse more
    than 100 bytes for each compressed one, and `yes` stops at 8 MB. awk functions call themselves
    64 deep. `printf` pads to 10,000 at most.
  - A script ends when its background jobs have: `sleep 100 & echo now` runs into the time limit.
  - The script is not a file: `grep '^#' "$0"` finds none. `. /dev/stdin` does not work.
  - An unclosed `a=(` or `"${x"` stops the whole script, where Bash runs the lines before it. So
    does a lone `{` in a quoted `${…}` (`"${v//{/(}"`), which `\{` avoids, or an escaped `\${` there.
  - A function calls itself about 150 deep in Chromium (100 through `$(…)`), over 400 in Firefox
    and WebKit: the browser's stack holds the calls. Past that the run ends with "calls nested too
    deep". `eval` and `bash -c` nest eight deep.
- **What differs in silence**, left as it is to keep the patches small, the most frequent first:
  - Input: the loop `while read -r -u 3 x; do …; done 3< f` has one input, so a `read` in it takes
    its line from `f` too. `read` reads the text given before the run, not the reader's keys while
    it runs. `dd count=3` uses up all of it. `exec 3<&0; exec < f`
    loses the input that 3 should keep, and after `(exec < f)` the script itself reads `f`.
  - Expansions: backquotes inside `${…}` stay text (``${x:-`date`}``; `${x:-$(date)}` works). A
    backslash that an unquoted `$r` brings into `${v//a/$r}` quotes nothing, where Bash makes
    `\\` and `\&` from there `\` and `&`; an `&` from `${r#x}` there stays one. In a
    here-document `${x:-a\\b}` and `${x:-\$}` keep every backslash. `${x:-"*"}` as a whole word
    becomes file names; between double quotes it does not. `${v#a{}` removes nothing, `${v#a\{}`
    does. A key in single quotes that holds `$`, `\` or `"` is not found (`${m['$x']}`); from a
    variable it is. `a=("[1]=x")` sets element 1; and in `local a=([1]="${a[0]}")` the `a` read is
    the new one. `set -u` does not notice an unset name inside another `${…}`.
  - Files: `tar -xv` writes the names to standard error. `ls -l` shows no link count, owner or
    group, so the size is its second column, not the fifth. `umask` does not change a new file's
    mode.
  - Order: `set -x` writes a command's trace after its output, `cat a missing b` its error after the
    text of `b`, and background output comes at `wait`. What a group writes to a descriptor of its
    own (`{ …; } 3>&1`) comes after its other output, and what `$(…)` or a pipeline's stage writes
    there joins its own output. No notice when a job ends. An error in a pipeline over several lines
    names the first.
  - Numbers: `printf '%.2f'` rounds the number as written (2.675 to 2.68, Bash 2.67). `seq -f` with
    fewer digits than its numbers have can round otherwise too, or end a number earlier or later
    (`seq -f '%.0f' 1 0.7 3`). `numfmt` rounds integers from 2^53. `jq` prints 1.10 as 1.1 and 1e2
    as 100.0.
  - Traps: `$BASH_COMMAND` is empty at `ERR` and `DEBUG`; at `ERR` a subshell's line is wrong. With
    `set -e` a command that fails in a function runs the `ERR` trap, as if `set -E` were on.
    `caller` names the wrong line.
  - Status: `timeout -s KILL` ends with 124, not 137.
  - The rest: `xargs -I {}` replaces `{}`
    in the command's name too. `$EPOCHSECONDS` and `$EPOCHREALTIME` are unset. `$BASH_VERSION` is
    5.2.15. `grep --color=always` colours nothing. `time` gives the real time only.
- **Size and time.** Bashkit is 8.2 MB of WebAssembly, 2.1 MB as downloaded, ShellCheck 5.8 MB
  and 1.2 MB; 3.4 MB in all. The run's worker lists ShellCheck too, for `check`, so a page with no
  editor downloads it with the first run: a file can be marked `lazy`, but no host acts on it yet.
  Measured on a busy machine (a load of 130), so full speed is faster:

  | | Both workers start | First run | ShellCheck, a check |
  |---|---|---|---|
  | Chromium | 1.1 s | 0.13 s | 0.1 s |
  | Chromium, held to half a core | 1.0 s | 0.10 s | 0.1 to 0.2 s |
  | Firefox | 3.9 s | 0.04 s | 0.1 to 0.2 s |
  | Firefox, held to half a core | 1.6 s | 0.03 s | 0.1 to 0.3 s |
  | WebKit | 1.4 s | 0.12 s | 0.1 to 0.3 s |
  | WebKit, held to half a core | 1.4 s | 0.09 s | 0.1 to 0.4 s |

  The run's limit is 30 s.

### L40. SMT-LIB on Z3, built from its release (2026-12-22)

`smtlib` runs SMT-LIB 2 scripts on Z3 5.5.0, the newest release (2026-12-05), in WebAssembly on
one thread. The newest SMT-LIB is 2.7; Z3 reads it, except `declare-sort-parameter`, for which it
has `declare-type-var`.

- **Whose build.** Z3's own CMake build under Emscripten. Z3's project supports and releases that
  target twice: the npm package `z3-solver` (`src/api/js`) and a Python wheel for Pyodide, both
  with its option `Z3_SINGLE_THREADED`. `_smtlib/z3.nix` takes the options of the second:
  `Z3_SINGLE_THREADED`, `Z3_POLLING_TIMER` (a time limit checked while solving, not by a timer
  thread) and WebAssembly's exceptions.
  - Why not `z3-solver` itself: its wrapper starts a pthread for each call that solves, which needs
    a SharedArrayBuffer.
  - Z3 took 24 to 52 minutes to build on 4 cores of a busy machine. `packages.smtlib-z3` is that
    build alone, so a change to anything else of the package does not repeat it.
- **One patch**, `_smtlib/polling-timers.patch`. With `Z3_POLLING_TIMER`, Z3 kept its deadline where
  a solver under a child limit never looked: `x³ + y³ + z³ = 114` went on past any time limit, so
  the host had to end the run as if it had crashed. A strategy's shorter timer also ended the whole
  search. The patch keeps the thread's timers in a list that each poll looks at, as the timer
  thread does. Z3's development branch has both faults still (2026-12-22).
- **The calls.** `languages/smtlib/playground.cpp` (C++, on Z3's `cmd_context`, as Z3's own shell)
  opens a context, evaluates a piece of the script and tells what the context knows. The C API's
  `Z3_eval_smtlib2_string` evaluates too, but cannot read a script without solving it, nor tell the
  sort of a declared name.
- **Outputs.** Four, all on Run, each useful alone: `run` (the answers, each at its command, and the
  errors), `model` (each `sat`'s values as a table), `core` (each unsat core's names with what they
  assert) and `proof` (each `unsat`'s proof). One solve serves them all (`solve.ts`): after each
  check-sat the worker asks Z3 for the model, the core and the proof while Z3 has them. A core and a
  proof need the script's own `:produce-unsat-cores` and `:produce-proofs`, since they change how Z3
  solves; without them the output says so.
  - A script with several check-sats has a line before each table, core and proof ("check-sat at
    line 12: unsat"), and one for each check-sat that has none.
  - A table shows 1,000 rows and says how many more there are.
  - An error in the page's hidden lines says so, since their numbers mean nothing to the reader.
  - What a script sends to standard output or error (`:regular-output-channel`) is printed. A
    script cannot redirect Z3's errors: they mark the run as failed.
  - No group of outputs: the script's own `get-model` puts the model among the answers.
- **Several playgrounds.** All of a page share the run worker. Each script that runs has an instance
  of the module of its own, 32 MB at the start, and they take turns at commands. A new run of a
  script ends its old one. An instance is used again if it stayed below 256 MB, since a WebAssembly
  memory never shrinks.
  - Why not one after the other: a hard problem in one playground would hold all others.
  - All turns go through one queue with one timer (`turns.ts`), set when a turn ends, so the worker
    reads the messages that have arrived before the next turn, however many scripts wait. A script
    that waits then says so, which restarts the host's time limit for it.
  - Stop waits until the end of the current command, this script's or another's, up to about 20 s: a
    worker on one thread hears nothing while Z3 computes. A script that waits ends at once.
  - Later: once the framework can interrupt a run by its id, Stop can end Z3's command too, since Z3
    looks at the clock while it solves.
- **Limits.** Z3 stops a command after about 20 s (some steps, such as turning a large
  multiplication into bits, do not look at the clock), and a search past 512 MB: the check-sat
  answers `unknown`, with the reason on the next line, and the script goes on. Any other command
  stopped at the limit fails the run with the same reason, since Z3's `simplify` then prints an
  unfinished term and does not say so. Past 960 MB Z3 ends, the run fails with "out of memory", and
  the next run has a new instance. The host's `timeoutMs` is 60 s for each command.
- **The editor.** Z3 reads the script in a context told to ignore each check-sat
  (`set_ignore_check`, as Z3's API does to read a script), so the syntax and sort errors are those
  of a run, at their terms, and it goes on after each. Hover gives a declared name its sort from
  the same context, and SMT-LIB's own names a sentence (`docs.ts`); completion offers commands,
  options, the script's names and what the logic declares; go to definition finds declarations and
  bound variables.
- **Sizes.** `z3.wasm` is 18.9 MB, 3.8 MB compressed, shared by both workers; each worker is about
  50 kB. The package is 19 MB on disk.
- **Times** (2026-12-22, in seconds, on a busy machine: load average 90 on 16 cores). "Start" is
  the language server ready; "first" is the first run of the puzzle, with the run worker's own
  start; "again" is a later one. No run comes near the limits of 20 s and 60 s.

  | Browser | Start | First | Again | Half a core: start | First | Again |
  |---|---|---|---|---|---|---|
  | Chromium | 0.7 | 0.4 | 0.05 | 1.1 | 0.7 | 0.04 |
  | Firefox | 3.7 | 0.2 | 0.1 | 3.0 | 0.2 | 0.1 |
  | WebKit | 3.6 | 0.8 | 0.2 | 7.6 | 0.9 | 0.3 |

- **cvc5 weighed, not built.** cvc5 1.5.0 (2026-12-09, BSD-3-Clause without its GPL parts)
  documents a WebAssembly build of its own (`--wasm=JS`). It would be a second module of about Z3's
  size with a second set of C++ calls, and it needs GMP (LGPL). It adds a second opinion, proofs in
  a documented format (CPC, LFSC, Alethe) and SyGuS. Not cheap, so not now; as an engine it would
  be a package of its own beside this one.
- **Not there**: `include`, a file system (`:regular-output-channel "file"`), stdin and argv (an
  SMT-LIB script reads neither), Z3's parallel mode, and a proof drawn as a tree (Z3's proofs share
  steps, so a tree repeats them many times over).

Checked by the unit tests (reader, places, models, cores, the shared solve), `smtlib-conformance`
(a sort error, hover, completion, a definition, each example's outputs),
`smtlib-limits` (time and memory limits, a fresh run after them, several scripts at once, a core
after a `pop`) and the spec in three browsers.

### L41. Uiua, BQN, egglog, ClojureScript, Logo and miniKanren (2026-12-21)

Each package here wires in what the language's own project already runs in the browser (L47).

**Uiua** (`uiua`), 0.19.1, its newest release (0.20 is in development); MIT.

- **Whose build.** The `uiua` crate with its feature `web`, compiled by rustc's own
  `wasm32-unknown-unknown` target and bound by wasm-bindgen: what Uiua's website runs in its
  editor (`uiua.org/pad`). One patch, for `&ims` (L87). `languages/uiua/engine` is a crate on it, since the website's
  own is one with its pages.
- **Run** evaluates the program as `uiua run` does, without its `test` blocks, and streams what it
  prints (`text/x-ansi`). Then come the values left on the stack: each drawn by Uiua
  (`text/plain`), or as a picture (`image/svg+xml`), if it is of numbers, 30 by 30 at least, grey or
  with two to four channels, 0 dark and 1 light. The picture is a PNG inside an SVG, since the
  protocol's image kind is SVG. One output with three kinds: only the one run gives them. An error
  is Uiua's own report, and it and the compiler's remarks each have a diagnostic at their place.
  `&exit` ends the run with its status. A value that a page's hidden lines left is not shown,
  unless the reader's code takes it: the hidden lines are compiled first, on their own.
- **Pictures the website shows and this does not:** animations (`&gifs`, `&ap`), which Uiua refuses in
  its own words, and arrays of complex numbers. **Amended** by L87: `&ims` shows its picture. A report of the tests is an output of
  its own (L92).
- **What a program reaches:** its output, the reader's input (`&sc`, `&rs`, `&ru`), the arguments
  (`&args`), the clock and random numbers. Files, processes, network and sound are refused in
  Uiua's own words. `&sl` waits by the clock, as a worker cannot block. Calls nest 100 deep as in
  the native release, not the website's 20: all three browsers' stacks hold it.
- **The editor compiles and never runs the document.** Uiua's compiler evaluates constant
  expressions as it goes; the editor asks for its lazy mode, which leaves them. Expanding a code
  macro (`^`), `comptime` and `quote` run the document's code whatever the mode, so a document
  with one is only parsed there: syntax errors, highlighting, hover and completion of glyphs,
  not of its own names. Uiua's formatter would run a program to fill in a `##` comment: such a
  comment passes through unchanged.
- **Glyphs by name.** Completion puts the glyph for a name (`reverse` gives `⇌`), and Format turns
  every name into its glyph, by Uiua's formatter, as the website does on Run. The page's
  controls have Format; nothing formats as one types, for the framework asks a server for no
  `onTypeFormatting`.
- **Glyphs are drawn in the reader's fonts,** here and for BQN: a package brings none. One without
  the glyph shows a box, and columns line up only where it has all of them.
- **Grammar.** Printed from the interpreter's list of functions (`src/grammar.rs`), so a name's
  short forms are known too; a test holds the checked-in file equal.
- **Size and time.** 1.6 MB (brotli), 11.9 MB on disk, most of it the module, which both workers
  load. From nothing to the first result, on 16 threads under a load of 70 to 80: 1.0 s in
  Chromium, 2.0 s in Firefox, 1.6 s in WebKit; at half a core 1.1 s, 1.9 s and 2.4 s. The next
  runs take milliseconds, the picture example up to 0.4 s. A run may take 30 s.

**BQN** (`bqn`), CBQN 0.12.0, its newest release; MPL-2.0 of the three licences it offers.

- **Whose build.** CBQN's own target `make emcc-o3`, by Emscripten. BQN's own project recommends
  it for ordinary use; its JavaScript version is slower and reads no input in a browser. One patch
  (`_bqn/entries.patch`, about 70 lines at the end of `main.c`) adds entry points for a page: run
  a file with its name and arguments and return its value if it is to be shown, compile without
  running, and `)explain` as text. The two entries CBQN has take neither a name nor arguments, and
  mix the value with what the program prints.
- **Outputs.** `run` streams what the program prints (`text/x-ansi`), then gives the last line's
  value as CBQN's REPL draws it (`text/plain`); an assignment or an export has none, nor has
  `•Show`, which printed it. An error is CBQN's report with every call it passed through, and a
  diagnostic at the innermost. `explain` is an output of its own: CBQN's drawing of how each
  statement is parsed, as BQN's website offers it. It follows the text and runs nothing.
- **What a program reaches:** its output, the reader's input (`•GetLine`, `•term`), the arguments
  (`•args`), the clock, random numbers, and an empty file system in memory (`•file`) that lasts
  one run. The build has no `•SH` and no `•FFI`, and there is no `/dev/tty`: Emscripten's is the
  browser's console, so CBQN says that it cannot write to it.
- **The editor compiles and never runs the document,** with the same CBQN. Hover shows the help
  page of a glyph, read at build time from BQN's own repository.
- **Glyphs.** BQN is typed with a prefix: `\` and a key (`\r` gives `↑`). The keys are the package's table of
  symbols (L116), each with the names that BQN's help has for its glyph. Format puts the glyph for each `\` and
  key in the document, for a program that was pasted. `\` means nothing else in BQN.
- **Calls nest 1024 deep,** not CBQN's 4096, which no browser's worker holds. Chromium's stack may
  end before that, from 230 to 700 calls through modifiers such as `¨`: the error is the same, but
  `⎊` cannot catch it.
- **Size and time.** 0.4 MB (brotli), 1.6 MB on disk; CBQN's module, 0.3 MB of it, is shared by
  both workers. The first result, on 16 threads under a load of 70 to 80, comes after 0.4 s in
  Chromium and 0.6 s in Firefox and WebKit; at half a core after 0.7 s, 1.0 s and 1.1 s. The
  limit is 20 s.

**egglog** (`egglog`), 3.0.0, its newest release; MIT.

- **Whose build.** The crates `egglog` and `egglog-experimental` through rustc's own
  `wasm32-unknown-unknown` target and wasm-bindgen, as the project's web demo has them
  (`egraphs-good/egglog-demo`). `languages/egglog/engine` is a crate on them, since the demo's own
  is one with its page. The second crate holds the project's own extensions, which the demo's
  programs use.
- **One patch** (`_egglog/until.patch`). The extensions' `run-schedule` never sees that an equality
  in `:until` holds, so a schedule runs past its goal, in egglog's own `math.egg` for ever. A
  schedule without a scheduler, `eval` or a command between its steps is also given to egglog's own
  command, which has no such fault and is type-checked in the editor.
- **Outputs.** Two, of one run: egglog runs a text once, and both show that run. `run` gives each
  command's answer as egglog prints it (`text/x-ansi`) and a verdict for each `check` and `fail`,
  on which egglog's command line is silent. `graph` draws the e-graph the program left, or had when
  an error ended it: a node for each e-class, named by its sort and globals, with its e-nodes, and
  an edge from each to the classes of its arguments. It draws 40 tables, as the demo does, and
  fewer rows of each while there are more than 200 e-nodes; a note names the tables that are not
  whole. The framework's graph has no clusters, in which the demo draws the classes, so a class is
  a node.
- **What a program reaches:** nothing but its answers. It reads no input and no arguments; `input`
  and `output`, which take a file, are egglog's own error.
- **The editor type-checks and never runs the document,** with egglog's own parser and checker; only
  its declarations run, which evaluate nothing. Its commands' and primitives' documentation is read
  at build time from the crates' source. Two kinds of mistakes show only in a run: a variable that
  nothing grounds, and those in a schedule that uses the extensions, but for the names of its
  rulesets. One shows only in the editor: a `primitive` that names a function whose `:merge` uses a
  global.
- **Size and time.** 0.7 MB (brotli), 3.6 MB on disk. The first result, on 16 threads under a load
  of 60 to 85, comes after 0.5 s in Chromium and 0.4 s in Firefox and WebKit; at half a core after
  0.5 s, 0.9 s and 1.1 s. The limit is 30 s.

**ClojureScript** (`clojurescript`, also `cljs`), 1.12.145, its newest release; EPL-1.0,
unmodified (L20).

- **Whose build.** ClojureScript's own compiler, which compiles itself: `cljs.js`, which its project
  supports and tests. `_clojurescript/engine.nix` builds it from the released jars with the Closure
  compiler's simple optimizations. No patch: about 500 lines of `languages/clojurescript/engine`
  take a program form by form, place its errors and answer the editor. SCI, an interpreter written
  in ClojureScript, was built first and dropped: it differs from both languages (a wrong number of
  arguments passes in silence, there is no `spec`) and is 20 times slower (`fib` of 27 in 2.8 s, not
  0.15 s).
- **Not Clojure on the JVM,** and its description and README say so. Numbers are JavaScript's: no
  ratios, no integers beyond 2^53. A character is a string. There are no Java classes, threads,
  agents or refs' transactions. `(+ 1 "a")` is a warning and gives `"1a"`. The alias `clojure` is
  left out, under which a program could print something else without a word. The project lists the
  differences at `clojurescript.org/about/differences`, which the description and the guide name.
- **Compared with ClojureScript compiled on the JVM,** on 413 expressions of every namespace offered:
  387 give the same text. The rest differ in how a library's function prints (`#object[Function]`,
  not its name), in JavaScript's words for a call of something that is no function, and in `this`
  outside a function, `nil` here. `(5)` and `("a" 1)` are errors before the run, and `1/2`, which the
  JVM's reader refuses, is 0.5. Of ClojureScript's own tests, the 41 files that need no other file
  run here: 514 tests, all right but for one that is wrong upstream and the few that need `eval`, a
  file's name or `test.check`.
- **Left out:** `eval`, `core.async`, the generators of `cljs.spec`, which need `test.check`
  (`s/exercise`, `st/check`), and the experimental `cljs.proxy`, which does not compile in more than
  one script. A program is one text and can require only the libraries.
- **Run** compiles the whole program first. Warnings go to stderr; with an error nothing runs. Then
  printed text streams (`text/x-ansi`), and the last form's value comes as the REPL prints it
  (`text/plain`), of a collection its first 100 items; a definition's is left out. What a
  program prints itself has no such limit: `(prn (range))` shows nothing until the run is stopped,
  unless `*print-length*` is set. An error shows its place, an `ex-info`'s data and the program's
  calls, and a diagnostic.
- **Each program runs in a worker of its own** (`program.ts`), which the run worker starts from a
  `blob:` URL, as the JavaScript package does, and ends with the run. ClojureScript writes on
  JavaScript's own types (`extend-type js/Date`), so runs in one worker would see each other's. An
  endless program is stopped with its worker, on Stop or at the limit, and the compiler stays. What
  it printed is shown, but after 10,000 writes output is gathered for 40 ms, so the last lines
  before an endless loop can be lost (amended 2026-12-25, L76: each 40 ms earns one more write,
  `languages/gather.ts`). The next run's worker is started once a run has ended, with the libraries
  loaded: a run costs what it did in one worker, and 0.1 to 0.3 s more only right after another,
  under a load of 60 to 80.
- **Promises.** `^:async` and `await` work. A run ends when the last form's promise has settled and
  its timeouts have fired, 15 s after the program at the latest; then what still waits is dropped,
  and a line says so, of an interval too. An error in a timer, or in a promise that nothing handles,
  ends the run at its place.
- **What a program reaches:** its output, the reader's input by `js/prompt`, a line at a time,
  `*command-line-args*`, and the browser's plain functions through `js/`. No files, and no network,
  by the frame's policy.
- **Macros of the program** are defined in its own text, though ClojureScript wants them in a file
  of their own. One runs as the program is compiled, in the run worker, so it cannot call the
  program's functions: an error says so. What it prints goes to stderr. The next program gets a new
  compiler, and JavaScript's types as they were. A promise that a macro leaves rejected restarts
  the run worker, for the framework takes it for a fault of the worker's.
- **The editor compiles and runs nothing of the document,** its macros neither: a macro's use counts
  as nothing. Where one may define a name, a hint says once that no unknown name is marked from
  there on. A name counts as local where it stands in the first vector of a form around it, so a
  program's own binding macros count too.
- **Size and time.** 0.5 MB (brotli), 5.3 MB on disk; both workers load the compiler. The first
  result, on 16 threads under a load of 60 to 80, comes after 1.1 to 1.7 s in Chromium, 1.3 to 2.2 s
  in Firefox and 1.9 to 2.1 s in WebKit; at half a core after 1.9 s, 2.5 s and 2.8 s. The next runs
  take 0.05 to 0.3 s, right after another up to 0.7 s, and with a macro of the program's own 0.4 to
  2.5 s. Calls nest 2000 deep in all three. The limit is 30 s.

**Logo** (`logo`), by jslogo, pinned by commit since it has no releases; Apache-2.0.

- **Whose build.** Joshua Bell's interpreter is written in JavaScript for the browser, follows
  UCBLogo, and is maintained: its tests grew all through 2026. One patch (`_logo/arity.patch`)
  sets a function's number of inputs without the interpreter's one `eval`, so the worker's policy
  needs none. jslogo's own tests run as a check on the patched script. Its flood fill, a file from
  another project without a licence, is left out; `drawing.ts` has its own.
- **Run** gives what the program prints (`text/x-ansi`), then the turtle's drawing
  (`image/svg+xml`): two kinds in one output, since only the one run gives them. jslogo's own
  turtle draws on a canvas that keeps its lines as SVG, so the picture is sharp at any size.
  `FILL`, `BITCUT`, `BITPASTE` and `PENREVERSE` need pixels: then, and for a drawing of more than
  1.5 million characters, the picture is a PNG of 600 by 600 inside the SVG. `SETTEXTCOLOR` colours
  what is printed, with the names of the palette that a terminal has too; other colours,
  `SETTEXTSIZE`, `SETFONT` and `CLEARTEXT` do nothing.
- **No animation.** The drawing is shown when the program ends, so `WAIT` does not wait. A program
  without an end is stopped after 25 s with its drawing, a recursion without an end after 20 000
  lists inside each other, before the browser's memory ends, and a single step is at most ten
  million long, since jslogo goes round the canvas for each width of it.
- **What a program reaches:** its output, and the reader's input line by line (`READLIST`,
  `READWORD`). jslogo gives a program no arguments, sound or files; `MOUSEPOS` and the like
  answer as if nothing were touched.
- **Errors with places.** jslogo's errors have none. The package reads the text as jslogo does
  (`tokens.ts`, compared on each program of jslogo's tests) and follows which words run, so an
  error has its place and the procedure calls it came through.
- **The editor runs nothing.** It has jslogo read the inputs of each instruction, at the top
  level, in procedures and in the lists of `REPEAT`, `IF` and the like, which finds unknown names
  and missing inputs. Hover and completion come from jslogo's own guide, read at build time.
- **Size and time.** 0.1 MB (brotli), 0.5 MB on disk. The first result, on 16 threads under a load
  of 60 to 85, comes after 0.2 s in Chromium, 1.2 s in Firefox and 0.6 s in WebKit; at half a
  core after 0.4 s in all three. A loop is several times slower in Firefox: 20 000 rounds of
  `MAKE "I :I + 1` take 0.3 s in Chromium and 2 to 3 s there. The host's limit is 30 s.

**miniKanren** is a library of the Scheme package, not a package: `(import (scheme base) (faster-minikanren))`.

- It is faster-miniKanren, pinned by commit since it has no releases; MIT. Its `mk.scm` and
  `numbers.scm` are unmodified but for `[` and `]`, which Chibi-Scheme does not read as
  parentheses. The project supports Racket, Chez Scheme and Guile; a library file of about 60
  lines here gives it the few names of R6RS that it needs.
- `(faster-minikanren numbers)` has the relational arithmetic. The project's own tests, 361, run
  as `checks.scheme-minikanren`.
- The editor knows both libraries' names, and offers them once the text names the library. Without
  the import, an error at one of them names it.
- Most published miniKanren is written with `[ ]`. The reader's code needs `( )`, and an error at
  the first bracket says so.
- It adds 11 KB (brotli) to the package's download.

### L42. R 4.6 from its source, with webR's patches and Flang (2026-12-22)

The R package (`r`) runs R 4.6.2, the newest release: R's own program with its own packages, and packages of
CRAN's where a site names them. GPL-3.0 of the two versions R offers.

- **Whose build.** webR's (`r-wasm/webr`, MIT), which Quarto's documents run in the browser. R comes from its
  release, its C compiled by Emscripten and its Fortran by LLVM's own Flang 23 with webR's changes for
  `wasm32` (`_r/flang-wasm32.patch`, 95 lines), which are on their way into LLVM. Its BLAS and LAPACK are
  those in R's sources.
- **Built from source, not webR's files.** webR's last release (0.6.1) holds R 4.6.0. Its program waits for
  its input on a channel from the page, which needs cross-origin isolation or a service worker, and calls
  JavaScript with `eval`, which a page's policy forbids. Here a C file beside R's
  (`languages/r/playground.c`) starts R and gives it the program, through the functions that R has for a
  front end. The cost is a build of Flang, an hour and a quarter on 4 cores for each version of LLVM, and
  then a quarter of an hour for R and the packages below.
- **Patches to R.** `r-configure.patch` (webR's): R's configure script knows Emscripten. `r-page.patch`:
  what a page has not is said in plain words, `readline()` takes a line of the page's input if there is any,
  and an error's or a warning's place is told. `r-wasm.patch`, in the page's build only: calls that nest deep
  go on in another of the browser's stacks, one buffer leaves the stack, and a connection to a URL says that
  there is no network.
- **Every run finds R as it was after its start,** so that variables, options, loaded packages, devices,
  the random seed and files never pass from one run to another, also after an error or a `quit()`
  (`languages/r/state.ts`). R's memory is copied once it has started and put back before the next run,
  with the file system and the list of loaded libraries that Emscripten's loader keeps in JavaScript. That
  takes some 10 ms, a new R half a second, and browsers do not give an old one back in time: each left 5
  to 25 MB, and Firefox had no room for the 146th. A shared library that a program loaded stays, as it was
  before anything called it. An R that a program broke (the browser's stack or R's memory was full) is
  replaced. An R that says anything while it starts is not used: one that lacked memory had gone on
  without its `stats` package. Checked by a program that removes and changes all it can reach, and by R's
  1212 programs, run one after another in four Rs.
- **Run** is `Rscript main.R`: what R prints streams (`text/x-ansi`), warnings and errors in R's own words,
  each with a diagnostic at its line, also inside a function: R keeps the place of each call. A statement
  that has a syntax error runs nothing, those before it do. Each plot is an item of its own
  (`image/svg+xml`), drawn by R's own `svg()` device on cairo with Liberation's fonts, 7 by 7 inches as
  everywhere in R; `dev.new(width = 9, height = 4)` makes one of another size. Pictures that a program saves
  with `png()` or `svg()` are shown at the end. One output with three kinds, since only the one run gives
  them. `tree` is an output of its own: R's syntax tree of the text, which runs nothing.
- **What a program reaches:** its output, the reader's input (`readline()`, `file("stdin")`,
  `scan("stdin")`), the arguments (`commandArgs(TRUE)`), the clock, and an empty file system that lasts one
  run. Sockets, downloads, `system()` and forks are errors that say so. Chinese, Japanese and Korean letters
  in a plot are boxes: the fonts hold none.
- **Compared with native R of the same build and options** (`checks.r-native`): 1212 programs, every example
  in the help of R's own packages and R's own tests. All but some 140 print the same text. `native.known`
  names those by cause, among them: a `long double` has 128 bits here and 80 on x86, so the last digit of a
  long sum can differ; an address has 32 bits; dates come from R's own time zone code, as on macOS and
  Windows, not from glibc's.
- **Recursion.** R calls itself through C for most of what nests (`sapply`, `do.call`, a method, a
  promise), and Chromium gives a worker 500 kB of stack: enough for 50 to 80 such calls, where native R
  makes 550 to 1700. So calls go on in further stacks, by WebAssembly's stack switching, which the three
  browsers have: R then nests as deep as natively: 555 calls through `tryCatch()`, 1247 through
  `sapply()`. A recursion without end is R's own error, the same in every browser, and a program can catch
  it. Only `deparse()` and `unlist()` of something nested 20,000 deep pass by R's check, and end the run
  with a sentence.
- **Packages** (`libraries`, `sources`, L61) are compiled as R's own: their R code is prepared by the native R,
  their C, C++ and Fortran by the page's compilers. The build reads what each compiled part calls, and
  stops at a C function that Emscripten does not have. Each library's names are bound within it
  (`-Bsymbolic`): the loader finds functions by name alone, and two packages with a C function of one name
  would share it. A package's bundle is unpacked when a program names it, with those that the native R
  loads for it. `.#r-packages` holds ggplot2 4.0.3 and dplyr 1.2.1 (9.8 MB with the packages they need)
  and R's 15 recommended packages (13.1 MB, survival and Matrix half of it). They are no part of `r`: the
  framework downloads every file of a worker at its start.
- **The editor runs nothing of the document.** R's own `parse()` gives the syntax errors with their places, in
  an R of the editor's own. Hover and completion come from R's environment, from the pages of its help,
  read at build time, and from a scan of the text.
- **Left out:** the help pages (`help()`, `example()`), 7.6 MB, nearly as large as R's own code; the framework
  downloads every file of a worker at its start. `languageserver` needs 43 packages and processes; `lintr`
  needs 15 packages.
- **Licences.** R is GPL-3.0; `licenses/` in the package holds the notice of everything linked or copied in.
  New to this repository: `Xfig` (`xspline()`), `libpng-2.0`, `HPND-sell-variant` (Fontconfig),
  `LicenseRef-ATT-Loess` (`loess()`), and `LicenseRef-Unlimited` (KernSmooth and boot).
- **Size and time.** 19.0 MB as served: 12.8 MB of R's files, 2.6 MB of program, 3.3 MB for cairo and the
  fonts. The editor's R and the run's start in 2.4 s in Chromium, 1.8 s in Firefox and 1.1 s in WebKit, on
  a machine with other work. The first run, a regression with a plot, takes 0.1 to 0.2 s. After 200 runs
  in one page memory is level in Chromium and Firefox; WebKit gains some 1 MB a run.

### L43. Zig on its own compiler and ZLS (2026-12-23)

The Zig package (`zig`) compiles the reader's program to WebAssembly in the browser, with Zig 0.17.1's
own compiler, and runs it there. The editor is ZLS 0.17.1, Zig's language server.

- **Whose build (L47).** Zig's own: its build script has a kind of compiler for this, `-Ddev=wasm`, with one
  thread, Zig's own generator of WebAssembly, its own linker and no LLVM. zigtools' playground
  (`playground.zigtools.org`) is made with it too, and the functions a page calls ZLS by are its file
  (`_zig/zls/zls.zig`). Both are compiled from nixpkgs' sources, for WASI, by the Zig of the same release.
- **Three patches**, each in `modules/languages/_zig`, with its reason at its head. Without them a
  program works, but one that fails cannot say where: Zig writes no debug information for WebAssembly.
  - `lines.patch` (48 lines): a program carries a list of its statements, with their places in the text and
    their functions' names. The page looks a failing program's stack up in it.
  - `traces.patch` (49 lines): the generator keeps Zig's error return trace, the way of an error through each
    `try`, which it left out.
  - `zls.patch` (6 lines): ZLS finds a site's libraries, for which it would run a build script.
- **Compared with native Zig** of the same release:
  - 477 programs of Zig's own tests and its language reference, against the same program compiled for WASI by
    LLVM: one wrong result, `@extern` of a name with a weak and a strong `@export`, which takes the
    weak one. Zig's tests skip some things on this generator. Of those, variables of a thread, `@sqrt` of
    `f80` and `f128` and a saturating shift by a large number gave the right results when tried; inline
    assembly in some forms, and symbols that another object file defines, stay unproved.
  - The places in the traces of 41 programs that fail: the same in 40. The other is the report of lost memory,
    which cannot say where the memory was taken.
- **The run** is `zig run` in Debug mode, Zig's default, with all its checks: an integer that overflows, an
  index outside a slice, a wrong field of a union, `unreachable`. Each ends the program with Zig's own words,
  and the page adds the calls that led there, each with its line of the text; Safari tells the functions'
  names alone. An error that leaves `main` shows its trace with the lines in every browser. A stack that is
  full and a status other than 0 are said in words.
- **What a program has:** the whole standard library, 1 GB of memory, a stack of 8 MB, files in memory (64 MB)
  that go with it, those beside the code among them, and a clock. `std.Thread.spawn` is a compile error, a
  connection or a process an error of Zig's. `io.async` works, one after the other; `io.concurrent`
  is `error.ConcurrencyUnavailable`. There is no C: Zig compiles that with clang, which is not here.
- **Input.** `stdin` and `argv`. Without an input text the program asks the reader for each line, where the
  browser can suspend it (JSPI); elsewhere it is at the end of its input. A program that sleeps lets others
  run in the same way.
- **Tests** are an output of their own, `check`: `zig test` on the document's `test` blocks, a verdict for each,
  with what it printed and the place where it failed. A program with `main` and tests has both outputs. A
  panic ends the tests after it, as natively, and the page says how many did not run.
- **Three listings**, each on its own: `wasm`, the program's functions in WebAssembly's text, linked to the
  lines they come from; `air`, Zig's typed form of them; `zir`, its form of the text before types. Zig
  prints the last two itself (`--verbose-air`, `ast-check -t`); wasm-tools' printer, a small crate
  (`languages/zig/printer`), prints the first.
- **The editor** is ZLS: hover, completion, signatures, definitions, references, renaming, highlights,
  semantic colours, inlay hints, and `zig fmt`. ZLS itself knows errors of the syntax and unused names; for
  errors of types it asks the compiler, natively in a process. Here the worker does that, a third of a
  second after the last key, and publishes both as one list.
- **Two workers** with the same compiler: a program without end stops the runner, not the editor. In the
  runner only the compiler takes turns; each program is an instance of its own.
- **A site's own libraries** (L61). `libraries` takes packages of Zig, directories with a `build.zig`, with
  those they need. Zig's own build runs their scripts at build time, which say what modules they offer;
  each must compile with this Zig. `sources` takes a file or directory of the site's own. A module that
  links C or that a build makes is refused.
- **Size.** 5.4 MB as served: Zig's library 3.4 MB, `zig.wasm` 1.3 MB (7.5 as it is), `zls.wasm` 0.6 MB. Both
  workers use the same files.
- **Times** in seconds from the loopback, on a desktop (load 2 to 12), and in brackets on half a core:

  | | Chromium | Firefox | WebKit |
  |---|---|---|---|
  | start | 0.2 (1.9) | 0.5 (4.3) | 0.3 (1.7) |
  | first run | 0.8 (14.7) | 1.2 (7.1) | 0.7 (6.9) |
  | next runs | 0.1 (0.8 to 2.8) | 0.2 (0.3 to 0.7) | 0.1 (0.6 to 2.5) |
  | WebAssembly | 0.2 (1.7) | 0.3 (0.7) | 0.2 (1.5) |
  | AIR | 0.5 (4.3) | 1.2 (1.6) | 0.5 (2.4) |
  | hover | 0.0 (0.6) | 0.0 (0.0) | 0.0 (0.8) |

  In the first run Zig reads its library; it keeps what it read for the next. The browser's processes
  together take 1.0 to 1.3 GB in Chromium, 1.2 to 1.5 in Firefox and 1.4 to 1.6 in WebKit, level over 200 runs in
  a row in one page, which take 100 to 180 ms each.
- **Licences.** Zig, its library and ZLS are MIT, as are the packages in ZLS. Parts of the library are ported
  from musl (MIT), Go (BSD-3-Clause) and LLVM (Apache-2.0 with its exception).
- **To watch.** Zig changes its library and its compiler with each release, and its ZLS follows: the patches
  apply without fuzz or stop the build, and the comparisons above are run again.

Checked by `zig-conformance`, `zig-behaviour`, `zig-libraries`, the unit tests of
`languages/zig` and the spec in three browsers.

**Amended 2026-12-24 (L72).** The manifest did not declare `input`, so a page never asked. The `run`
worker now has two variants of the same files: the first with the probe `jspi` and the feature `input`,
the second for a browser without JSPI, where the page says that the input must be typed before Run, or,
where it shows no input field, that the program runs without input.

### L44. Nix, by its own evaluator (2026-12-22)

The Nix package evaluates an expression with Nix's own evaluator, `libnixexpr` of Nix 2.36.1,
compiled from its release source by Emscripten. nil is its language server and nixfmt its formatter.

- **Why Nix's own.** Nobody publishes a maintained WebAssembly build of Nix's or Lix's evaluator, but
  Nix is C++ that Emscripten compiles. So the build is Nix's own code through a compiler that others
  maintain (L47). It gives Nix's values, traces and messages, and the store paths of derivations.
  Turned down: snix (its `snixbolt` runs in a browser), which aims at Nix 2.3; iets, most of the
  language, whose memory grows from run to run; Brix, a few weeks old; the evaluators in
  JavaScript (nix-eval-js, nix2js, onyx), which their authors left years ago.
- **What is compiled.** The files that evaluation needs, listed by name in `_nix/library.nix`, with
  OpenSSL's hashes, BLAKE3 and Boost's parser of URLs. Nix's own Meson build is not used: it asks for
  SQLite, curl, libgit2 and others that a page cannot use. What stands in for them, `standins.cc`,
  says in plain words what a page does not have.
- **Patches of Nix,** 100 changed lines in three files. `libcxx.patch`, 8 lines, is for LLVM's C++
  library. `no-coroutines.patch`, 72 lines, takes out two streams between coroutines, which Boost does
  not have for WebAssembly; evaluation never uses them. `deeper.patch`, 20 lines, calls `deeper.hh`
  where evaluation recurses.
- **C++ of our own beside it,** 890 lines, none of it evaluation: the command, which reads the arguments and
  prints (`main.cc`, 388 lines), the stand-ins (320), and what gives the evaluator new stacks (36) and
  GNU's regular expressions (146), both below.
- **Recursion.** Nix ends 10,000 nested calls with an error of its own. The stack that an engine gives a
  worker holds some hundred to a thousand of them. JavaScript Promise Integration (JSPI: Chrome 137,
  Firefox 153, Safari 27) starts a function on a new stack. Each time 32 kB of the module's stack are
  used, evaluation goes on upon a new one, started from the event loop, so that Chromium, Firefox and
  WebKit reach Nix's limit. An engine without JSPI ends such a run with "Nix broke down: something in
  it is nested too deeply."
- **Regular expressions** come from the C++ library, and LLVM's differs from GNU's, which Nix has on
  Linux: on 15 of 112 expressions it refused what GNU's takes, such as `(a|)b`, took what GNU's
  refuses, or gave other groups. So GNU's `<regex>` is compiled in, from the compiler's package,
  unchanged (`regex.hh`); all 112 now agree.
- **Outputs.** `run` is the value in full, on one line, or laid out as `nix repl` does when it is
  longer than 80 characters; `nix eval` prints one line however long. A derivation is shown by its
  path, as there. With `--eval`, `--json`, `--xml` or `--raw` among the arguments the text is exactly
  `nix-instantiate`'s. `json` is what `nix eval --json` prints, `derivations` what `nix derivation
  show` prints, `parsed` what `nix-instantiate --parse` prints. The first three share one evaluation;
  the fourth evaluates nothing and follows the text. Above its JSON, `derivations` has a graph of which
  derivation needs which, where one does and there are 60 at most: in the JSON those are hashes.
- **A derivation is evaluated, not built.** Its paths are right: they are hashes that Nix computes. The
  store is in memory and lasts for the run. Reading what a build would make is refused in Nix's
  words, with import from derivation switched off.
- **nixpkgs.** `<nixpkgs>` holds nixpkgs' `lib` at this flake's nixpkgs, 1.0 MB of text (0.2 MB to
  download) that loads with the engine. `import <nixpkgs> { }` says that the packages are not there:
  they are 47,000 files. The list of maintainers is left out, as it is people's data.
- **Libraries of a site.** `libraries` and `sources` are each found by name, `<name>`, in the run. Nix
  parses every file of them and imports each when the package is built.
- **The editor.** nil's analysis and its handlers of requests, called one message at a time from a
  small crate (`languages/nix/server`), as its own loop needs threads and processes. `nil.patch`, 13
  lines, lets it build without them. nil sees one file: it does not know the names in `lib` (they come from a list, L93), in a file
  beside the code or in a library. nixd was turned down, as it needs threads and processes. The
  formatter is nixfmt's library in a small command of ours, at 100 columns as `nixfmt` has it.
- **Stop, and several playgrounds.** Each evaluation has a worker of its own, which ends with it (L55).
  This build of Nix has no garbage collector, so its memory goes only then: at most 2 GB, after which
  the run ends with "out of memory". It has 60 seconds.
- **Compared with the native Nix 2.36.1,** letter by letter, at each build (`nix-native`): Nix's own 493
  tests of the language, nixpkgs' tests of `lib` on the library as it ships (`misc`, `systems`, `fetchers`,
  `path`), 192 expressions, the 112 regular expressions on 64 strings each, the store paths of
  nixpkgs' hello, Firefox and NumPy, and the examples in each output. Nothing differs but what
  follows. By hand, nixpkgs' `lib/tests/modules.sh` passed all its 415 cases.
- **Not as native.** A page has no network, Git, builds, other programs or settings of the machine, and
  the words that say so are ours. After a mistake in the arguments, the line that points to `--help` is
  left out. Values nested several thousand deep do not become JSON: "nested too deeply".
  `builtins.currentSystem` is `x86_64-linux`. Where the site hides lines, a position that is printed
  inside a value counts them too, as `builtins.unsafeGetAttrPos` does.
- **Sizes and times.** 2.2 MB to download, 9.4 MB on disk: `nix.wasm` 0.9 MB, nil 0.5, nixfmt 0.6, `lib` 0.2.
  Measured in Chromium, Firefox and WebKit at a load of 10: the start 0.15, 0.19 and 0.28 s, a first run
  0.07, 0.04 and 0.04 s, a module of `lib.evalModules` 0.05 s. Held to half a core: 0.7, 1.3 and 1.9 s,
  then 0.4, 0.2 and 0.3 s. The memory of 1,000 runs in a row in Chromium is level.

### L45. Erlang on the BEAM and on AtomVM; Elixir on the BEAM (2026-12-22)

Both languages run on their own compilers: OTP 29.0.6's, and Elixir 1.20.5's. Two projects have
built a virtual machine for them for the browser, and the package takes both (L47), the more
complete one first:

| | The BEAM, by Popcorn | AtomVM |
|---|---|---|
| Whose | Software Mansion's port of OTP's own virtual machine (Popcorn 1.0.2, Apache-2.0), with their patches and none of ours | The AtomVM project's build for Emscripten (Apache-2.0 or LGPL-2.1), branch `release-0.7` at `a0bb8cd`, with a patch of 139 lines |
| Needs | threads: an isolated frame (Chromium), or a page its site isolates (every browser) | JSPI (Chrome 137, Firefox 153, Safari 27) |
| Variant | the first | the second, Erlang's only |

- **Why both.** OTP has had no emulator without threads since OTP 21. Without AtomVM, Erlang would
  not run on an ordinary page in Firefox and Safari. AtomVM costs the reader nothing where the BEAM
  runs, and a site 2.4 MB on disk.
- **What is ours on AtomVM.** Of the patch (`atomvm.nix` says what each part is for), 83 lines build
  it without threads, 11 are an instruction of OTP 29's, and 45 mend six errors. About 355 lines of
  Erlang (`languages/erlang/beam/atomvm/`) fill gaps of its library, each module with the gap it is
  for; when AtomVM fills one, the module goes. Both are accepted at this size (2026-12-22); more of
  either is a new decision.
- **What AtomVM cannot do is an error that names it,** `{not_supported_by_atomvm, …}` or `undef`, or
  a sentence: `ets:tab2list`, `foldl`, `info`, `match`, `select`, the traversals, ordered tables and
  heirs; `counters` and `atomics`; `re`; files, OTP's include files too; names in `global`; integers
  over 256 bits; native records; new code for a loaded module; some keys of `process_info/2`; the
  local time of another day; `apply/3` with more than 12 arguments; a process that starts in a
  function built in, but for `erlang`'s own (`spawn(ets, insert, …)`). A few wrong arguments, such
  as `binary:copy/2` with a negative number, end the virtual machine, and the run says so.
- **What differs there without an error** would need a change of the virtual machine.
  - Numbers: `lists:keyfind/3` and `keymember/3` do not match 1 with 1.0; `0.0 =:= -0.0` is true;
    `max(1, 1.0)` and `min(1.0, 1)` are the second; `~p` prints `1500.0`, not `1.5e3`;
    `string:to_float("1.5e")` finds no number; `phash2` gives other numbers.
  - Errors: `badarity` comes without the fun and its arguments, and `spawn/1` raises it in the
    caller; the reason that a monitor or a link gets has an empty stack trace; a stack trace leaves
    out the caller of a function that itself calls nothing, may show a call twice, and has the
    number of the arguments for the arguments.
  - Others: a map's keys come in another order; `is_process_alive/1` holds for a moment after
    `exit(P, kill)`; `erlang:display_string/1` prints nothing; `erlang:hibernate/3` with wrong
    arguments waits for good; `erlang:system_info(otp_release)` is 27.
  - Time: it interprets, so the compiler, itself Erlang, takes 3 to 7 s for a program of 100 lines,
    and 12 s where it has large records (the BEAM: 0.2 to 0.5 s). The compiler's optimizer is left
    out there (`no_ssa_opt`): it takes longer than it gains.
- **OTP's own tests on both,** each case inside a run, with a limit of 10 s: of 694 cases in twelve
  suites the BEAM passes 598, AtomVM 306. AtomVM misses most of `ets` (8 of 162 pass: they list all
  tables at their end), `logger`, `maps`, `timer` and `binary`, and passes 75 of `supervisor`'s 96.
- **Checks as you type** are the compiler's in Erlang. In Elixir they are the errors of syntax
  alone: to compile a module is to run its body and its macros, and nothing runs before Run. A text
  that ends the editor's virtual machine, by macros that take all memory, is marked with what the
  machine said, and the next text gets a new one.
- **Outputs.** Erlang's `run`, `core` (Core Erlang) and `beam` (its instructions), Elixir's `run`
  and `quoted` (the syntax tree). No group: nobody needs two of them side by side.
- **Every run has a virtual machine of its own, which ends with it.** Playgrounds on a page share a
  worker, so nothing else would keep a run from what another left. JavaScript ends it, by ending the
  BEAM's threads or by letting AtomVM leave its stack, so a Stop needs nothing of the program. The
  next one starts then. At most four are there at a time. One that crashes ends its own run, with an
  error: OTP 29's compiler has a bug by which `try spawn(fun(X) -> X end), ok catch _ -> ok end`
  crashes the ordinary BEAM too.
- **The text a page puts before the code** is a file of its own to the compiler, so messages, stack
  traces and `?LINE` count from the reader's first line. With such a text Elixir evaluates the
  program's top level, where it else compiles it, and the text may not open a `defmodule` that the
  program closes.
- **Built from source, but for two:** Elixir's modules and `eunit`'s are nixpkgs' (`elixir_1_20` on
  OTP 29), as compiled Elixir is the same anywhere. OTP's documentation is that of nixpkgs' OTP
  29.2.
- **Not there.** Mix, Hex and packages; the network; `crypto` on the BEAM (Popcorn builds without
  OpenSSL). OTP's applications but for `kernel`, `stdlib`, the compiler and, on the BEAM, `eunit`.
  `~tp` prints "日本" as text, where `erl` without `+pc unicode` prints numbers. Both grammars ship as
  source: the precompiler refuses a pattern of each.

| | Download | First run: Chromium | Firefox | WebKit | Next run | Pressed at once |
|---|---|---|---|---|---|---|
| Erlang on the BEAM | 3.5 MB | 2.1 s | 3.9 s, isolated | 2.3 s, isolated | 0.2 to 0.4 s | 0.6 to 1.0 s |
| Erlang on AtomVM | 2.6 MB | | 1.9 s | 1.3 s | 0.2 to 0.3 s | 0.2 to 0.3 s |
| Elixir | 4.8 MB | 3.4 s | 6.2 s, isolated | 3.9 s, isolated | 0.2 to 0.6 s | 0.9 to 1.5 s |

Seconds from the press of Run, the virtual machine's start included, on 16 cores at a load of 40 to
55; "pressed at once" is as the last run ends. At half a core a first run takes 2.3 to 12.8 s, one
pressed at once 0.5 to 2.7 s. Two hundred runs in a row of each, in each browser, end well, take no
longer at the end and leave the browser's memory level. The limit of a run is 60 s (`timeoutMs`).

**Amended 2026-12-26 (L83).** The patch of AtomVM has 197 lines: 53 more, so that a receive and a literal cost
their own size. `logger` writes to the standard error, as on the BEAM.

**Amended 2026-12-27.** AtomVM is at `b771563` of its branch. It keeps a list of more than 65535 bytes whole by itself
now, so that part of the patch is gone, and 195 lines are left. `ets:update_counter/3` past 134217727 is an error
there, where it gave a negative number. OTP stays at 29.0.6, although 29.2.1 is out: the patches of Popcorn's newest
release, 1.0.2, and those of its branch `main` are both for 29.0.6.

### L46. The packages on a remote: checked as a page runs them, and Rocq 9.3 with MathComp (2026-12-21)

**The checks.**

- **The engine server, not a client of our own.** `lean-examples` and `lean-native` drive the
  worker with the framework's `startPackage(dir, { remote })`, through the framework's own
  engine server on loopback. `languages/lean/client.ts`, a second client of the protocol, is
  gone. The checks now cover the wire, the ticket and admission too.
- **Started, not imported.** `tests/remote.ts` starts `paidia-remote <engines> --jail
  unsafe-process` (the framework's `packages.remote`) and reads its address and secret.
  The framework's `@paidia/remote/testing` offers the same as a library, but it is
  AGPL-3.0-or-later, which rule 7 does not list. `modules/dev/remote.nix` gives a check the
  program and its package's engine (`remoteTask`).
- **A browser spec.** `tests/lean.spec.ts` starts the engine server and the framework's test
  server with that remote, in three browsers (`tests/remote-page.ts`): Run names the remote and
  nothing connects before the reader presses it; then a run, the goals at the cursor and an
  error. The harness directory (`packages.e2e-playgrounds`) holds the packages of
  `remotePackages`; the site does not, since its host runs no server.
- **A host without the goals kind** is a unit test of the adapter: `startPackage` names every
  kind, as a page does.

**Long output is bounded**, Lean's and Rocq's (`languages/_remote/messages.ts`). A remote ends a
session whose worker sends a message over 4 MiB, and one `#eval` or `Search` can print more. A
document's diagnostics are at most 128 KiB of JSON and a run's messages 512 KiB, shared among the
commands. A command that is cut says how much is left out; its errors come first. Both servers say
all of a document's diagnostics again after each command, so a page hears the newest at most every
400 ms, and the last at once when nothing is left to check. A message of the server's own over
64 MiB becomes an error (`languages/_remote/child.ts`).

**An answer is about the text it was asked of**, Lean's and Rocq's. When a document is edited or
closed, the adapter ends each request about it that still waits, with `ContentModified`: a run (with
hidden files too), goals, a step, a name's detail; for Rocq also hover and completion. The servers
alone do not. Lean goes on with the new text, and a run gave what that one printed as its own;
coq-lsp forgets the requests about a document that is closed.

**Goals carry their names** (the goals kind's `name`), each as its language prints it: Lean's
`case succ`, Rocq's `?base`. Rocq names a goal only when asked: by `?[base]`, or for every case
after `Set Generate Goal Names`. From Rocq 9.3 the name may be a path, `?S.O`.

**`rocq-server`: Rocq 9.3.1 with the Standard Library and MathComp 2.6.0,** native in the remote's
jail, from nixpkgs' `rocqPackages_9_3`.

- **A package of its own,** neither a variant nor a remote of `rocq`. A manifest names its engine
  on a remote by the hash of that engine's build, so every site with Rocq, with a server or
  without, would have to build this one (its closure is 0.8 GiB). And the versions differ: the
  browser's is Rocq 9.1, the newest that coq-lsp's WebAssembly build has. So `rocq` stays the
  default. A site with a server may offer `rocq-server` beside it, or in its place
  (`engines.rocq-server pkgs { id = "rocq"; aliases = [ "coq" "v" ]; }`); the reader's code leaves
  the page only with their consent.
- **rocq-lsp from the commit that Rocq 9.3.1's own CI builds** (`2635f09`): its last release,
  0.2.5, is for Rocq 9.1 and nixpkgs has none for a later one. Built as upstream's opam file
  says, without a patch (`_rocq/server.nix`).
- **One adapter for both** (`languages/rocq/adapter.ts`): goals with tags and names, steps, what
  is still checked, a name's detail. The browser's worker is that adapter over the WebAssembly
  build's channel, the remote's over the server's standard input and output. For `rocq` this
  changed what follows; its own Rocq and coq-lsp are the same.
  - A run waits for coq-lsp's answer about the whole document, and then has its last messages.
  - Notes on plugins at a `Require` are left out, one for each that is loaded and a warning that
    less is cached for one coq-lsp does not know (Elpi's, under MathComp): they say nothing of the
    reader's document. An error never is.
  - The page is not told of the diagnostics of hidden copies (a run with hidden files, a name's
    detail).
  - Only the fields that name a document are renamed, and a place outside the reader's documents
    is `playground://outside/`. coq-lsp hears the language `rocq` whatever the package's id.
  - Any error of coq-lsp's is the answer's, not an empty result. The browser's worker hears of an
    edit only once it has checked the document.
  - A document may have any number of errors. At its limit (`max_errors`, 150 by default) coq-lsp
    stops, and answers no request that waits.
  - It also stops, and answers none, where Rocq fails with an anomaly, such as a stack overflow.
    Once it is idle, the adapter asks it for the document again: a run is answered with what was
    checked, a step goes as far as that, goals up to there are asked for again, and those further on
    are answered with an error that says so.
- **Many messages** are bounded as above. When a document has more of them than a page is sent, the
  adapter also tells rocq-lsp to say them only at the end of a check, until the reader opens or
  edits a document. `Search nat.` with MathComp loaded and 60 sentences after it were 260 MB; now
  they are 12 MB from the server and 0.3 MB to the page.
- **One check for both** (`languages/rocq/verify.ts`): every example twice, goals, names, detail,
  steps, diagnostics, a document with 200 errors, a `Search _.` with 60 commands after it, `psatz`
  without its solver, and on the remote an edit during a run, a sentence without an end (L85) and
  `psatz` with a goal that it proves and one that takes too long. Each example's messages are also those of `rocq compile`, on the
  remote's own Rocq.
- **MathComp is a library, required by name** (`From mathcomp Require Import boot algebra.`).
  It overrides notations of the prelude and warns of each. MathComp's own files turn those
  warnings off, and so do the two examples, in their first line.
- **The outputs are two results,** each its own: `goals` at a place, and `run`, the messages
  and problems of the whole document. The messages (`text/plain`) and the problems (the
  diagnostics kind) come from one check, so they stay one output.
- **The jail holds a copy of what rocq-lsp loads** (`_rocq/server.nix`): its program, the compiled
  libraries, and of OCaml and its libraries only the plugins and `META` files. nixpkgs' own
  packages refer to their `dev` and `doc` outputs and to the OCaml compiler, 2.6 GiB in place of
  0.8.
- **`psatz` works.** Rocq's tactic starts a solver, CSDP, through a program of Rocq's own,
  `csdpcert`. That one starts it through `/bin/sh`, which a jail does not have, so it is built
  again with a small patch (`_rocq/csdpcert.patch`): it starts CSDP itself. Rocq hears of nothing
  while it waits for the program, not of an edit either, so the patch also ends the two after 20 s
  of the processor's time, or 40 s on the clock where the server is busy; `psatz` tries twice at
  most. In the jail `PATH` names them and nothing else. CSDP works on one thread
  (`OMP_NUM_THREADS`), as the jail has one processor. CSDP and the numeric libraries under it are
  0.2 of the 0.8 GiB. The browser's Rocq has no solver. The adapter says each of the two, no solver
  and too long, in a sentence in place of Rocq's words: how to install CSDP, or an anomaly to
  report.
- **Its limits.** 3072 MiB of memory, 1200 CPU seconds, and 130 s of work without a word, since an
  output may take 120 s (60 s in the browser, which has no MathComp to load). Measured 2026-12-22
  under the real jail (bubblewrap, seccomp, Landlock, a cgroup), with a limit of 8192 MiB so that
  the numbers are the need:

  | Document | First run | Memory at its peak | CPU |
  |---|---|---|---|
  | none, the start alone | 0.5 s | 50 MiB | 0.1 s |
  | the prelude | 0.3 s | 64 MiB | 0.2 s |
  | MathComp's `boot` | 1.5 s | 230 MiB | 1.0 s |
  | `boot` and `algebra` | 6.6 s | 1167 MiB | 5.4 s |
  | all of MathComp, with the reals, `lia` and `lra` | 9.5 s | 2015 MiB, of them 1934 not the page cache | 11.6 s |

  Each row has the documents above it open as well; the last document alone takes 1690 MiB. Under
  the 3072 MiB the last row is the same, 2013 MiB, with nothing reclaimed. A second run takes
  0.1 s. `rocq compile` of the `algebra` example takes 1080 MiB by itself, so the memory is Rocq's
  own. A session has at most 12 processes and threads, 14 while `psatz` runs.
- **Licences.** Rocq and rocq-lsp are LGPL-2.1; the libraries under them, Elpi and Hierarchy
  Builder are LGPL, MIT, BSD-3-Clause and ISC. MathComp is CeCILL-B, which the author allowed for it
  on 2026-12-18. `sos`, in Rocq's micromega plugin, is HOL Light's, under its old licence
  (`LicenseRef-HOL-Light`; the browser's Rocq has it too, with its text). Node holds minimatch
  (BlueOak-1.0.0) and uses SQLite, which is in the public domain. CSDP is under CPL-1.0, the numeric
  libraries under it BSD-3-Clause. The author allowed those of `sos`, minimatch, SQLite and CSDP on
  2026-12-22. The jail holds no shell: the framework's Node comes without npm.
- **The texts,** of this jail and of Lean's, lie in `licenses/` beside each worker (`nix build
  .#rocq-server-remote`, `.#lean-remote`; `_remote.nix`), a directory for each package, with where
  its source is. They come out of the sources, and for the C library and a few more, whose sources
  are large, from SPDX's list.

Checked by `rocq-server-conformance` (the kit through an unsafe-process remote),
`rocq-server-examples`, and `tests/rocq-server.spec.ts` in three browsers.

### L47. No backend or port of our own (2026-12-21)

A package here adapts and wires in what already brings its language to the browser: a build that
the language's own project or a reputable one makes, or the language's sources through a compiler
target or backend that others maintain (Emscripten, wasi-sdk, js_of_ocaml, GHC's and Go's own).

- **Small patches are fine** where the build would otherwise not work. Each is a patch file with
  its reason.
- **Out is the missing piece itself:** a WebAssembly backend written here for the language a
  toolchain is written in, or a large rework of a runtime.
- **Otherwise** the language stays out, or runs native on a remote (L23), until such a build or
  backend exists. Each new package's decision names whose it takes.

Decided by the author, 2026-12-21.

**Amended 2026-12-22: four larger ones,** allowed by the author, each for what is named here and no more: the waits and
locks of .NET on one thread (L53, about 450 lines), mends to TeaVM's class library for Java (L38, about 480), the command
and the stand-ins around Nix's own evaluator (L44, about 890), and the checks that a Fortran program gets in Flang's own
form (L54, about 380).

### L48. LLVM IR on LLVM's own tools (2026-12-22)

One package, `llvm-ir`: a text in LLVM's intermediate language, checked as it is typed, run,
interpreted and optimized by LLVM 23.1.8, all in the browser. A code fence names it `llvm-ir` or
`llvm`; `ll` is linear logic's.

- **Whose build (L47).** The compiler is the C package's (L34), the same file by content, so a
  page with both fetches it once. LLVM's reader, verifier, lint and its interpreter `llubi` are
  LLVM's own libraries, built the same way into a second, small module (`ir.wasm`) behind one C++
  file (`ir.cpp`), so that an editor waits for no compiler.
- **`opt`, LLVM's program for its passes,** joins clang and lld in `llvm.wasm` by a patch
  (`_cc/opt.patch`): the passes are in clang already, so it adds 0.16 MB to 63, 35 kB compressed.
  LLVM can build its tools into one program; the patch asks for that, takes out an option for
  plugins that lld has too, and gives a hidden one that clang has too another name. The C and C++
  packages grow by as much.
- **The compiled run** (`run`). The program becomes WebAssembly by clang, at a level the reader
  picks, is linked with the C package's library and runs with input and arguments.
- **Pointers as wide as the text's own.** Most texts are for a 64-bit Linux, and say so in numbers: a
  structure has 24 bytes, a member is 16 bytes from its start, a pointer goes through an `i64`. Such a
  text is compiled for WebAssembly with a 64-bit memory (wasm64), by LLVM's backend like any other; a
  text for a 32-bit machine, or for WebAssembly itself, for wasm32. A structure that lies otherwise
  in memory there, as one with an `i64` does on i386, is found by its layout, and the text refused.
- **The C library for 64 bits** is Emscripten's (6.0.9, nixpkgs'; musl and dlmalloc): wasi-libc has
  no build with 8-byte pointers. In its form for programs outside a page it asks the host only for
  functions of WASI, so the languages' WASI host serves it (`languages/wasi.ts`, `wide`). It is built with
  Linux's error numbers. A patch (`library64.patch`) gives `clock_t`, `suseconds_t` and `sigset_t`
  Linux's sizes, lets `raise` do what `sigaction` was asked, and adds a check of the heap that says
  what is wrong. A text of 64 bits takes a `long` and a `size_t` as `i64`, as on Linux. Small
  functions beside it (`runtime/program.c`) open and delete files, which are in memory, call a
  handler of `SIGABRT`, and return `div`'s result in one number, as Linux does. `stat`, `fstat`,
  `lstat`, `mkdir`, `dup`, `fcntl`, `ioctl` and `poll` return -1, "Function not implemented". A
  program that calls for another file operation is not linked, and the message names it.
- **Functions of the C library** are called with the types that the text's calls have. C's old
  `int puts();` is `declare i32 @puts(...)`, which says nothing of them. One that the library has
  with other types is an error that names both.
- **Browsers.** 64-bit memories are in Chrome and Edge since 133, Firefox since 134 and Safari since
  27.3: 75.9 % of readers (caniuse.com, "Memory64", 2026-12-22). The three browsers of the tests have
  them (Chromium 159, Firefox 159, WebKit 27.2). The worker asks when such a text runs, and says in a
  sentence that this browser cannot run it yet; the editor, the interpreter, the passes and texts of
  32 bits work without. No fallback: it would be a lowering of pointers of our own (L47).
- **A text without a target** is taken for x86-64 Linux. A text written by hand has no `target`
  line as a rule, and is for a machine whose `size_t` has 64 bits: LLVM's language reference calls
  `@malloc(i64 64)`, and `lli` and clang take such a text for the reader's own machine. A text copied
  from the C package's "LLVM IR" output is for wasm32, so that output begins with its
  `target triple`.
- **`printf` is told the types of its values,** and stops at one that its format does not fit
  (`runtime/format.h`), in the interpreter too.
- **Undefined behaviour ends the compiled program** where LLVM leaves it to chance and a check is
  cheap: a load, a store or a call through a null pointer, a division by zero or one that does not
  fit, and `unreachable`, each with its line. The compiled run says nothing of the rest.
- **The interpreter** (`interpreter`) is where the rest is seen: `llubi` knows poison and `undef`,
  and stops where a program does something undefined, with the reason: a branch on poison, an address
  out of bounds, memory used after it was freed. Not everything: a value that was never written, or
  `undef`, it takes for some value and does not report. It lists the steps, each with its line and
  result, the first 150 and the last 50 of at most a million. Of the C library it has what `llubi`
  brings, with `printf`'s flags and widths added by a patch (`llubi.patch`), and ten functions written
  in LLVM IR (`runtime/interpreter.def`). It stops a program without an end too, so the reader sees
  where it goes round.
- **Passes** (`passes`): up to three of fifteen passes, one after the other, or the pipeline the
  text names in a `RUN:` line as LLVM's own tests do, which may be any that `opt` takes, analyses
  such as `print<domtree>` too. The first lines of the result name the options of that line that are
  left out, or say that it has no pipeline. `optimized` is a whole optimization, O0 to O3 or for
  size, which since LLVM 23 is O2 with the attribute `optsize`. The result begins with the command
  that makes it, and each line is linked to the reader's line it comes from. A function with
  `optnone`, which clang writes at O0, is left alone by every pass: a sentence says so.
- **Control flow** (`graph`): a graph for each function, its edges with LLVM's words (T, F, a
  switch's values), its blocks linked to the text. The framework's labels are one line, so a block
  shows its name and not its instructions. Not LLVM's `dot-cfg`: that is a file for another
  program to draw.
- **WebAssembly** (`wasm`): the text of what `run` compiles, without the checks, linked to the
  lines.
- **The editor:** LLVM's reader goes on after an error, one for each function; then its verifier
  and its lint. Hover and completion have LLVM's language reference, taken from its source when
  the package is built (`reference.ts`; Apache-2.0 with LLVM's exceptions), and the types LLVM
  finds for the names. Definitions, uses, and quick fixes for the length of a string and for a
  pointer type of old: LLVM 23 still reads `i32*` and takes it for `ptr`, and the editor says what
  to write now. The language server for LLVM IR proposed upstream (llvm-project pull request
  161969) is not in a release and gives neither errors nor hover nor completion.
- **The grammar** is written here from the words of LLVM's lexer: LLVM's own for editors, and
  Shiki's, do not know `ptr`.
- **What does not run says why:** another processor's intrinsics, types (`x86_fp80`) and assembly,
  a pointer of another width than 32 or 64 bits, a function that nothing defines, C++'s library, a
  function that shares a structure with the program that Linux has in another form (on 32 bits most
  that do; on 64 `regcomp`, `regexec` and `pthread_attr_init`), rounding modes.
- **C's `va_list`** is refused where a program reads it by hand, for every machine but WebAssembly:
  clang writes into the text how that machine keeps the values of `...`, and a program made of it
  would read others. Handing the list to `vprintf` or its like works in a text for Linux on x86-64
  or AArch64, by a load in front of the call; through another function of the text it is refused.
  `va_arg`, LLVM's own instruction, works; clang writes it for Apple's ARM.
- **A text for macOS or Windows** runs with this library, whose numbers are Linux's: `O_CREAT` and
  `CLOCK_MONOTONIC` are others on macOS, and a wide character has two bytes on Windows. A program is
  refused if it calls a function where that matters: `open`, `clock_gettime`, `sigaction`, on Windows
  `wcslen` and its like too (`OfOthers`, `OfWindows` and `Wide` in `ir.cpp`).
- **Compared with LLVM on Linux** (`llvm-ir-native`; nixpkgs' LLVM is 23.1.6). Ten C programs,
  compiled by clang for x86-64 at O0 and O2, and eight texts print the same here at O0 and O2, and
  end with the same status; so do four of them in the interpreter. One of the texts has every
  operation and intrinsic that LLVM makes a call of for WebAssembly (`native/calls.ts`), but for
  three that no library here has: `roundeven` of an `fp128`, and a `half` from one or back. Four
  texts are the same after each of the fifteen passes and after O0 to O3. What differs:
  - an address printed by `%p` is another, and a null one is `0`, not `(nil)`; `rand` and some of
    `strerror`'s texts are musl's, whose mathematics leaves `errno` alone;
  - LLVM knows no costs of another processor here, so the vectorizer and the unroller may choose
    otherwise: a loop that x86-64 gets in vectors at O2 stays as it is. The result says so in its
    first lines;
  - memory ends at 512 MB, calls nest as deep as the browser allows (L34).
- **Sizes,** compressed: 15.3 MB, 13.4 MB of it the C package's compiler and 0.5 MB its library. The
  library for 64 bits is another 0.5 MB, marked `lazy`; no host fetches a file later than the rest yet
  (L60). The editor needs 0.9 MB: `ir.wasm` (0.8 MB) and the language reference. On disk 68.3 MB,
  63.6 of them in a site's directory already if it has C.
- **Times** in seconds, in Chromium, Firefox and WebKit; the load was 60 on 16 cores. The text is
  the example "Variables, for the passes", which has no target and so runs with 64-bit pointers.

  | | No limit | Half a core (the first two) |
  |---|---|---|
  | start of both workers | 1.0, 1.7, 3.0 | 2.1, 5.4 |
  | first error shown, after the start | 0.3, 0.4, 0.4 | 0.6, 0.9 |
  | first run | 0.3, 0.1, 0.3 | 0.7, 0.4 |
  | run after that | 0.1, 0.1, 0.2 | 0.2, 0.2 |
  | first result of passes | 0.1, 0.1, 0.1 | 0.2, 0.0 |

  A run may take 60 s, as in C. After 200 runs in one page, all outputs in turn, each browser has
  as much memory as after the first ones.

- **A site's own libraries** would be archives or bitcode made by the same clang for
  `wasm32-wasip1`, linked after the C library; not built.
- **Missing.** Exceptions (`invoke` with `landingpad` compiles, C++'s library to throw them is not
  there), threads, a debugger, the control flow after passes.

Checked by `llvm-ir-conformance`, `-input`, `-behaviour` (how a failing program says
why, each output, every pass, the editor) and `-native`, the unit tests beside the code, and a
spec in three browsers.

### L49. RISC-V and MIPS assembly on RARS and MARS (2026-12-22)

**RISC-V assembly (`riscv`), MIPS assembly (`mips`).** The assemblers and simulators that courses
use: MARS for MIPS (Pete Sanderson and Kenneth Vollmar) and RARS for RISC-V (Benjamin Landers),
which was made from MARS. Both are Java with a window of their own; here they are JavaScript,
without the window.

**Which part is whose.**

| Part | Whose |
|---|---|
| Text to machine code, what is wrong with a text, what each instruction and system call does, the texts on instructions | RARS 1.6 and MARS 4.5, in their maintained form without a window, `Specy/rars` and `Specy/mars` (MIT), of 2026-11-10, with the patches below |
| Java to JavaScript | TeaVM 0.17.1 (Apache-2.0), with the class library it brings |
| The workers, the messages in other words, the outputs, the texts on directives, registers and system calls, the grammars | this package (`languages/mars/`), shared by both but for a dialect each (`riscv.ts`, `mips.ts`) |

- **Why the maintained form.** It has what a page needs: a class that JavaScript calls, input that
  is waited for, a run in slices, observers of the memory. The original sources would need the same
  changes again. It is built from its source, not taken from npm: the built files there leave out
  Java's own checks (below).
- **Whose build.** TeaVM's, as the projects' own recipe has it, called without Maven
  (`_mars/simulators.nix`, `Link.java`). `strict` is on, which the recipe leaves off: without it an
  index past the end of an array goes on in silence.
- **JavaScript, no WebAssembly.** TeaVM makes both. Its WebAssembly runs RARS 1.5 times as fast, but
  Chromium and Firefox refuse the module it makes of MARS. One kind for both is simpler, and the
  speed is enough.
- **Two builds, one source.** A module with both simulators would make each playground load both;
  they share no class, as each has its own copy of what MARS had.
- **Two workers.** The editor's assembles and never runs. In the run worker, runs at the same time
  have a simulator each, a new instance of the module, since both keep their state in static fields.
  They take turns of 40 ms, by a timer: in WebKit a message to itself would hold up the timers of the
  other runs, which the simulator waits for.
- **One simulator for runs one after the other** (2026-12-23). RARS and MARS set back what a program
  left, but for a branch before its delay slot (`mars-run`). `registers` and `memory` are read at a
  run's end. Before, each run made an instance, all from one evaluation of the script, and the same
  loop took up to three times as long from the fifth run on. An engine keeps with a script what it
  has learnt of its functions; each instance has classes of its own, and V8 gives up on code that has
  met more than four. So an instance for a run beside another one is made from the script evaluated
  anew. Doing that for every run is as fast, but Chromium's memory grew by 600 MB in 200 runs: V8
  keeps the optimized code of the old instances.

**The outputs.** `run` is the console: what the program prints, and where a fault stopped it, as
text and as a diagnostic. `registers` and `memory` show what that run left: the registers that the
program names or changed, and each place it wrote, by its label. Asked again or alone, they run the
program themselves, on what its last run was given (`languages/last-run.ts`, as for ARM), and say
what ended it. `listing` is the machine code beside its lines, with the instructions that stand for
a pseudo-instruction, made as the text changes.

- *A page's hidden setup* is a part of the program. `listing` starts at the reader's first line;
  `registers` and `memory` say that what the setup did is shown too.

**The dialect** is RARS's and MARS's own.

- *A directive they do not have* is an error that says what to write instead. They pass over it with
  a warning, and the program is then another one.
- *A number that does not fit* its `.byte`, `.half` or `.word` is an error, as in LLVM's assembler.
  RARS and MARS store its low bits, some with a warning. A number fits if it does with or without a
  sign: `.byte` takes -128 to 255.
- *64 bits.* A RISC-V program is one for 32 bits, or for 64 if it says `.attribute arch, "rv64gc"`,
  as for GNU's assembler. An instruction for 64 bits in another program is an error that says so.
- *Delay slots.* A MIPS branch takes effect at once, unless `.set noreorder` stands above. MARS then
  has delay slots for the whole program, so a branch outside is an error. So is a delay slot with an
  instruction that stands for several, of which only the first would run there.
- *Where a program starts:* at a global `_start`, else at a global `main`, else at the first
  instruction.
- *System calls* have the numbers of RARS and MARS (`ecall` with `a7`, `syscall` with `$v0`):
  printing, reading, memory, time, random numbers and the end. Hover on the number says what it
  does. In a program for 64 bits those that print a whole number (1, 34, 35, 36) print all 64 bits,
  where RARS prints the low 32; the one that reads a whole number (5) takes 32 bits, as in RARS.
  Files, dialogs, sound, the keyboard and display at `0xffff0000`, and waiting for an interrupt are
  not here: each is an error at its line.
- *Input.* Text in the page's field is the whole input; without any, the program waits for the
  reader's line. Reading a number or a line after the end is an error; the call `Read` of descriptor
  0 gives 0 there.
- *The end* is a system call. A code other than 0 is an error. Running past the last instruction and
  `ebreak` end a program too, with a note. A program that does not end is stopped after 20 s by the
  package, so its registers and memory are still shown; `timeoutMs` is 45 s. The call `Sleep` counts
  toward the 20 s, waiting for the reader does not.
- *The manual's forms that RARS writes otherwise:* `fence` alone and with letters (`fence rw, w`),
  `csrw`, `csrs` and `csrc` with the CSR first, `fsrmi` and `fsflagsi`. RARS's own forms work too.

**Hover** on an instruction shows the simulators' own descriptions, with their slips mended
(`riscv.ts`); nothing is from a processor's manual.

**The patches** mend what gave a wrong result, or another program than the text says, without a word
(`_mars/*.patch`, each with its list at the top).

| Patch | What was wrong |
|---|---|
| `rars-numbers` | floating point: results that are not a number, conversions to whole numbers (2.5 gave 3), the flags for overflow and underflow, the sign of zero in `fnmadd` and `fnmsub` |
| `rars-assembler`, `mars-assembler` | numbers that do not fit wrapped (`.word 4294967296` stored 0), `.word label, -1` was refused, `1+2` was two numbers, `.float` rounded twice; RV64's `li 0x80000000` was negative; a branch to a label named like an instruction went astray; unknown directives and escapes, and instructions among the data, were left out; macros or names that double each other, and a value repeated 100,000,000 times, held up the worker; `.space` made room where no memory is |
| `mars-instructions` | `cvt.w.s` and `cvt.w.d` did not round to the nearest; `bgt` and `ble` with 2147483647; `la` with a register checked for overflow |
| `rars-run`, `mars-run` | a jump to where no instruction is ended the program as if it were done; a load from the keyboard's or display's address gave 0; for 64 bits a whole number was printed by its low 32, and `sd` stored at any address; a length that is negative, or more than the memory, was a fault of Java's. a program stopped before a delay slot left its branch to the next one. MARS's setting for delay slots gets its place in the JavaScript class. A load tells no observer, which took longer than the load |

**How it was compared.** `reference.ts` writes programs that run every form of nearly every
instruction on edge values. It leaves out those that end or trap a program, wait, order memory, or
read a counter or a register of the system. It assembles the programs here and with LLVM's assembler
21.1.8, and runs both here and in QEMU 11.1.2: 1,217 forms with 486,800 cases for RV32 and RV64,
1,580 forms with 632,000 cases for MIPS. Every result, flag and stored byte is equal. For 2 forms of
RISC-V and 141 of MIPS LLVM has none like them, and QEMU ran the words made here. 229 lines of data
gave the bytes that LLVM gives, or are refused. `reference-<id>.jsonl` keeps the results, and
`checks.<id>-reference` compares with them, for MIPS with and without delay slots.
`checks.<id>-behaviour` has the rest: when MIPS's traps, checked sums, products and divisions end a
program (3,024 cases, by their definition), RISC-V's counters, every system call, each way to end,
runs at the same time and one after the other, the messages, the help and the colours.

**Where they differ from a processor.** The registers start at 0 but for `sp` and `gp`. A program
can neither read nor change its own instructions. RISC-V: a load or store at an address that is no
multiple of its size is an error, though for 8 bytes a multiple of 4 is enough; there are no
compressed instructions and no vectors; an address, a length or a code is the low 32 bits of a
register, also in a program for 64; `fence` does nothing, and `cycle` counts instructions. MIPS:
`ctc1` that asks for another rounding is an error.

**Licences.** RARS, MARS, their maintained form and RARS's JSoftFloat are MIT; TeaVM's class library
is Apache-2.0, with parts of Apache Harmony; its tables of characters are Unicode's (Unicode-3.0).
The texts are beside the module.

RISC-V is 0.25 MB to download and 1.1 MB on disk, MIPS 0.21 MB and 1.0 MB. The times are from before
the lock's move to framework 1c0452c, which prints otherwise (L60): on a machine of 16 cores with
other work on it (the load average beside each), at full speed and with the browser and the test
held to half a core; the first number is RISC-V's (32 bits), the second MIPS's:

| | Load average | Load, start and first run | Next run | Instructions a second, computing | The same, with a load and a store in five | Printing 17.8 million characters |
|---|---|---|---|---|---|---|
| Chromium | 16 | 0.31, 0.27 s | 56, 99 ms | 7.1, 4.7 million | 4.0, 2.4 million | 0.7, 0.9 s |
| Chromium, half a core | 21 | 1.7, 1.3 s | 0.4, 0.6 s | 3.2, 2.0 million | 1.9, 1.2 million | 2.2, 2.9 s |
| Firefox | 15 | 0.45, 0.43 s | 0.1, 0.2 s | 3.5, 2.6 million | 2.4, 1.8 million | 1.4, 1.7 s |
| Firefox, half a core | 16 | 1.7, 1.3 s | 0.2, 0.5 s | 2.1, 1.6 million | 1.4, 1.2 million | 3.4, 3.5 s |
| WebKit | 18 | 0.44, 0.34 s | 94, 139 ms | 3.2, 3.9 million | 2.7, 2.6 million | 0.8, 1.1 s |
| WebKit, half a core | 17 | 2.4, 2.3 s | 0.5, 0.6 s | 2.6, 2.0 million | 1.6, 1.4 million | 2.9, 3.0 s |

The times are also from before runs shared a simulator. Since then the next run of a short program
takes 2 to 13 ms in all three browsers at full speed. Ten runs of one loop of 2 million instructions,
the first and the last of them, at a load average of 18 to 24:

| | RISC-V before | RISC-V now | MIPS before | MIPS now |
|---|---|---|---|---|
| Chromium | 0.42, 0.99 s | 0.56, 0.31 s | 0.72, 1.97 s | 0.69, 0.24 s |
| Firefox | 1.57, 1.86 s | 0.88, 0.59 s | 1.00, 1.68 s | 0.79, 0.78 s |
| WebKit | 0.52, 0.87 s | 0.42, 0.26 s | 0.75, 1.19 s | 0.47, 0.31 s |

RV64 runs at about three quarters of RV32's speed. The limit of 20 s is five times the slowest
print.

### L50. x86-64 assembly on Blink, by NASM or by LLVM (2026-12-22)

Two packages run a program for 64-bit Linux in the browser: `x86-64` in NASM's syntax, and
`x86-64-gas` in the GNU syntax, with AT&T's order of operands or Intel's. An assembler makes an
object file, LLVM's JITLink makes a program of it, and Blink, an emulator, runs it.

- **Whose builds.** Each part comes from its own project's sources, compiled by a compiler that
  others maintain (L47). Blink (`5d4016b`, its newest commit; its last release is of 2023) and NASM
  3.02 by Emscripten 6.0.9; LLVM 23.1.6's assembler for x86 and JITLink by clang with the WASI
  SDK's libraries, and with YoWASP's patch, which lets LLVM's support library do without signals
  and processes. Blink runs as an interpreter: no JIT, no threads, no `SharedArrayBuffer`.
  **Amended 2026-12-26 (L82).** LLVM is the C package's, its release, patch and options.
- **Two assemblers, two packages.** Books, courses and the NASM manual write
  `mov [answer], rbx`; gcc, clang and the kernel write `movq %rbx, answer(%rip)`. Neither assembler
  reads the other's text. LLVM's costs 0.5 MB more, so only a page in that syntax loads it. It has
  the GNU syntax and a permissive licence, so GNU's own assembler (GPL) is not needed. Left out:
  FASM, whose licence is not on rule 7's list; YASM, which reads NASM's syntax and had its last
  release in 2014; MASM, which is not free software. There is no C library: a program calls Linux
  itself.
- **The linker** is JITLink, LLVM's linking library, in both: it works in memory and takes
  0.15 MB. The sections lie where Linux's linkers put them: `.text` at 0x401000, code and
  `.rodata` read-only, each on pages of its own. A text with `main` and no `_start` gets a start
  that calls `main` and exits with its result, as compiled C expects.
- **Four outputs, each on its own.** `run`, the console, with input and arguments; `registers`,
  the general registers, flags, and what vector and floating-point registers were used; `memory`,
  what the program wrote, by label; `listing`, the bytes beside the lines, which follows the text
  and runs nothing. The first three are one run of the program.
- **How a program stops.** A fault is an error at its line with the reason: a division by 0, an
  address with no memory, a write to `.rodata`, an address that is not aligned, a `ret` that
  nothing called, code that ends without `exit`. A program that does not end is stopped after 20 s
  of its own time, and shows the registers and memory it had. A run gives way every 40 ms, so
  Stop, input and another playground's run are heard. For that the clock is looked at after each
  system call too, and a repeated string instruction (`rep stosb`) runs in parts of 4,096; one
  call that fills many megabytes still holds the worker while it does. Nothing is kept of a run
  that the reader stopped.
  **Amended 2026-12-26.** What a run was given is kept from its start, as for ARM (`languages/last-run.ts`): after a
  Stop, Registers and Memory run the program on the same input and arguments. They ran it on none.
- **What a program prints** goes out through the framework's `print()` as one text; the reason why a
  run stopped has an `id`, which keeps it apart (L60).
- **Limits of a run.** Printing 24 Mi characters stops a program with a sentence, and its registers
  stay: at 32 Mi, or 20,000 pieces, the host would end the worker, and another playground's run
  with it. The files of a program take 64 MiB together; after that `write` answers that the disk is
  full.
- **A page's setup** (`firstLine`) is a part of the program. The listing leaves out what the setup
  made, and with it data of the reader's without a label right after some of the setup's; the
  registers and the memory cannot tell it apart, and say that it is included.
- **One machine for each run.** Blink keeps its state in globals, so each run is a WebAssembly
  instance of its own, with its own memory and files. Two playgrounds on a page share the worker
  and never a machine; one that crashes or is stopped takes nothing with it.
- **What the machine has.** The instructions up to AVX2, FMA, BMI and x87. What it lacks is an
  error at its line: MMX, AES, SHA, AVX-512, `fxsave` and `xsave`, and all that only a kernel may
  run. Blink would have run some of these wrongly. `cpuid` names none of them. Of Linux it has
  input, output, files in memory, memory, time, handlers for its own faults, and `getrandom`. A
  handler may mend a fault and return: the instruction then runs again with the registers it had,
  and a `rep stosb` with what is left of its count. Any other call (a thread, another process, a
  socket) is an error with the call's name, not `ENOSYS`, which many programs overlook; so is
  memory shared with a file (`MAP_SHARED`), as neither would see what is written to the other.
- **Compared with a processor.** `x86-64-reference` runs 7,535 forms of 1,160 instructions, those
  of NASM's own table that the machine has, each from 24 states full of values at the edges, and
  compares registers, defined flags, memory and signals with what an Intel processor gave
  (`reference.txt`). The same forms run on places that are not aligned, that are read-only, and at
  the end of memory. Another part assembles each form with both assemblers: the bytes agree, or are
  another encoding of the same instruction. Compared once, without a check that repeats it: each
  form with memory where the pages are closed and a handler opens them, the instructions of the
  stack the same way, and 50,000 random ones, most of them long string instructions.
- **Patches of Blink** (`blink.patch`): 169 lines added and 69 removed in 20 of its files. They mend
  results and flags, alignment, writes to read-only memory, the end of a page, and what a program's
  handler gets of a fault. Each is a fault that comparison found:
  - flags: `inc` and `neg` set AF; `popcnt` and `comiss` clear it; bits 1 and 3 have their fixed
    values; `popf` leaves IF, and a program starts with IF set;
  - 32-bit results clear the upper half: `imul`, `lodsd`, `cmpxchg8b`; a failed `cmpxchg` keeps it;
  - `bsf` and `bsr` of 0 leave the register; `scas` compared in the wrong order; `cmpps` took more
    than 3 bits of its number; `rcpps` and `rsqrtps` take denormals as 0;
  - vector operands that must be aligned stop the program when they are not;
  - read-only memory: string instructions, pushes, `fstp tword`, masked stores and system calls
    wrote to it in silence;
  - a fault of a push, of `movaps [address], xmm0` or of `mov [address], al` says where it wrote;
  - `pop [rsp+8]` takes the address after `rsp` moved; `enter` copies the frames that its second
    number asks for, and stops where the top of its own cannot be written;
  - `cmov` reads its place in memory also where its condition is false;
  - over the end of a page, `mov rax, [qword address]` and `maskmovdqu` read or wrote other bytes;
  - a fault puts the registers back as they were (`rsp`, the vectors of AVX, the count of a string
    instruction), so that a handler can mend it, and no number is written in part that crosses the
    end of a page; the handler gets the flags with PF, and no address for one that is not aligned;
  - the stack is not for code, as on Linux since 5.8 for a program that does not ask for it;
  - `gettimeofday` without a place for the time is no error;
  - `cpuid` can leave out `fxsave`.
- **Patch of NASM** (`nasm.patch`):
  - repetitions by `times`, each round of a `%rep`, and the lines only the preprocessor reads, count
    against NASM's own limit of lines (here 1,000,000): `times 1000000000 nop` and a `%rep` in a
    `%rep` in a `%rep` are errors, and do not fill the memory or run for minutes;
  - `[rax + 0x1ffffffff]` lost its upper bits in silence; it warns now, as smaller ones did;
  - `resb` of 2 GiB, or of less than 0, `dup` of 64 Mi or more, and `times` of 4 Gi made nothing, or
    too little, in silence: now errors;
  - `jmp 0x401000` went elsewhere in silence: the ELF writer took the address for a distance.
- **LLVM's assembler** has no patch of ours. What it reads otherwise than GNU's, `assembler.cpp` and
  `gnu.ts` mend or say:
  - `len = . - msg` and then `mov edx, len`, in Intel's order, read the memory at address `len`: it
    is the number now, as for GNU. Where LLVM does not know the length yet, because a jump in between
    may become longer, it is an error that names `offset len`;
  - errors: `shl %ebx, %eax`, which LLVM takes for a shift by 1 of a newer processor; `push` of a
    number that needs more than 32 bits, which it cut to 16; `.float 1e39`, which became infinity;
  - warnings: `movb $300, %al`; `1 << 64`, which is 1; a macro's argument with a space beside a `-`
    or `*`, which GNU's splits in two. A shift by a name's value is not looked at;
  - `.fill` with more than 4 bytes fills the rest with zeros;
  - the rest of a program was dropped in silence once a repetition's text did not fit in memory: now
    an error;
  - what held the worker for minutes is an error: more than 20,000 uses of macros and repetitions, a
    name whose value is made of more than 4,096 others, and 1,000 digits in a row.
- **Known differences.** The last digits of `fsin`, `fcos`, `fptan`, `fpatan`, `f2xm1`, `fyl2x` and
  `fyl2xp1`, one as a rule and more for large numbers (six hexadecimal ones for `fsin` of 10^10);
  the digits after the twelfth bit of `rcpps` and `rsqrtps`, which differ between processors too;
  which of two NaNs `dpps` passes on; the addresses in `fnstenv`'s result. The flags that the manual
  leaves undefined after an instruction (`mul`, `bsf`, `lzcnt`, `shld`, `andn` and others) are not
  a processor's. A segment register that is read or written to memory is an error. `rdtsc` reads
  the browser's clock, which moves in coarse steps. An AVX instruction that a processor refuses for
  its encoding (a `vvvv` that must be ones, a prefix 0x66 before it) runs here; only bytes from
  `db` or `.byte` make one. `vmovddup` with 32 bytes of memory does not touch the last eight. A
  handler learns of a fault what the processor says but for small things: which of two bad
  addresses of `movs` or `cmps` came first, which byte of a masked store, a bit of the error code,
  the flags in the middle of a `repne`, and how far a `vpgatherdd` came.
- **Editor.** Errors are the assembler's own, at their lines, as the reader types. NASM takes
  `mov [x], 5` as one byte without a word; here that is a warning. Hover and completion know 945
  instructions, the directives, the registers and the text's own names. Their words are this
  package's (`instructions.ts`), as the processor makers' manuals may not be copied. So are both
  grammars.
- **Licences.** Blink ISC, its instruction decoder Apache-2.0 (from Intel's Xed); NASM BSD-2-Clause,
  with zlib's inflate; LLVM Apache-2.0 WITH LLVM-exception, with xxHash (BSD-2-Clause);
  Emscripten's and WASI's C libraries MIT, BSD-2-Clause, CC0-1.0 and Apache-2.0. The texts are
  beside the files. Files with other terms are left out, and nothing here needs them: Blink's BIOS,
  `getopt`, `fma` and `realpath`, and LLVM's MD5, which only a `.pseudoprobe` of inlined code asks
  for: that is an error. LLVM's build fails if one of its own such files is linked.
- **Size.** 0.62 MB to download for `x86-64` (NASM 0.28, the linker 0.15, Blink 0.11, the workers
  0.08) and 1.1 MB for `x86-64-gas` (the assembler with its linker 0.92).
- **Times**, on a machine with 16 cores that others used too (load 49 to 53), so upper bounds. Half
  a core is a CPU quota on the browser and the test's driver together:

  | | Chromium | Firefox | WebKit |
  |---|---|---|---|
  | both workers start: NASM, GNU | 0.33, 0.47 s | 0.42, 0.86 s | 0.51, 0.57 s |
  | first run | 0.10, 0.09 s | 0.05, 0.04 s | 0.12, 0.10 s |
  | instructions a second | 40 million | 32 million | 26 million |
  | half a core: both workers start | 0.49, 0.61 s | 0.52, 0.71 s | 0.80, 0.87 s |
  | half a core: first run | 0.18, 0.08 s | 0.09, 0.06 s | 0.26, 0.12 s |
  | half a core: instructions a second | 31 million | 31 million | 25 million |

  At a load of 40 it was 64, 54 and 56 million instructions a second. The limit of the three
  outputs of a run is 45 s, over twice the 20 s after which the worker stops a program; the
  listing's is 10 s.

Checked by `x86-64-conformance`, the same of `x86-64-gas`,
`x86-64-behaviour`, `x86-64-reference`, the unit tests of `scan.ts`, `lines.ts`, `nasm.ts` and
`execute.ts`, and the spec in three browsers.

### L51. ARM assembly: LLVM's assembler, ASim's simulator (2026-12-22)

**ARM assembly (`arm64`).** A64, the instructions of 64-bit ARM processors, in the syntax of the
GNU assembler. LLVM assembles a program, and ASim, Chris Terman's assembler and simulator for
teaching (MIT licence), runs it.

**Which part is whose.**

| Part | Whose |
|---|---|
| Text to machine code, and what is wrong with a text | LLVM's assembler (its library MC), of nixpkgs' LLVM 23 |
| Addresses, filled in between sections | LLVM's linking library (JITLink) |
| What each instruction does, the caches | ASim's simulator, with the patch below |
| The call into LLVM (`assembler.cpp`), its messages in other words (`messages.ts`), the list of what runs (`forms.ts`), the memory and its faults (`machine.ts`), the outputs, the help | this package |

- **Why not ASim's own assembler.** Its dialect is not GNU's, and it says nothing where the two
  differ: `.long` had 8 bytes, `1<<2+1` was 8, `add x0, x1, w2` read all of `x2`, and `. - label`
  was wrong in `.data`.
- **Whose builds.** LLVM's libraries are compiled for WebAssembly with the WASI SDK, with the part
  for LLVM of YoWASP's patch, which others maintain; it touches nothing of the assembler
  (`_arm64/assembler.nix`). A patch of two conditions does (`_arm64/llvm.patch`): `mov w0,
  #0x100000005` put 5 into `w0` without a word, and is now an error, as for GNU's assembler; the two
  gave the same answer for 6,000 constants. ASim is its own source
  (`github.com/computation-structures/asim`) at its newest commit, of 2026-06-10; it has no
  releases. `join.ts` puts its three files into one script, without the 5-stage pipeline (it draws
  a diagram) and CodeMirror; `machine.ts` extends the simulator's class and replaces the methods
  that touch the page. ASim's `package.json` says ISC, npm's default; its LICENSE and file headers
  say MIT. The manuals in its `docs/` are Arm's: nothing of them is copied or shipped.
- **What of LLVM is left out.** Two files of its support library have licences of their own: the
  matcher of regular expressions and the conversion between UTF-8, UTF-16 and UTF-32. The module holds
  neither: `assembler.cpp` gives LLVM the C++ library's matcher and writes its answer without LLVM's
  JSON.
- **What runs.** Integer arithmetic, bits, moves, conditional selects, branches, loads and stores,
  `hlt`, `brk`, `mrs` and `msr`: 120 mnemonics and the conditional branches. ASim reads some of the
  others as a wrong instruction, so what runs is a list of what was found right, 241 of LLVM's
  names for the forms of instructions, not a list of what was found wrong. Any other is an error at
  its line that names what is missing: floating point and vectors, atomics, barriers, pointer
  authentication.
- **Linux's calls.** Tutorials print with `svc #0`, so the machine answers four calls as Linux on
  arm64 numbers and answers them: `read` (63) of descriptor 0, `write` (64) to 1 and 2, `exit` (93)
  and `exit_group` (94), the number in `x8`. `x0` gets the count, `-EBADF` for any other descriptor
  or `-EFAULT` for an address outside the memory; the flags and the other registers stay. `read`
  gives a line at a time, as a terminal does. A status other than 0 is an error, in the words
  Scheme's run has for it. Any other call is a fault at its line that names the number and the calls
  there are. So is macOS's `svc #0x80` with the number in `x16`, which has a warning as it is typed.
  A buffer that reaches past the memory is used up to its end; Linux goes by whole pages. ASim
  decodes `svc` and leaves it to a handler, so its patch did not grow. Nine programs gave the same
  text, results and status as with QEMU 11.1.2 on Linux.
- **Outputs.** `run` is the console: `write` prints to its two streams, and `msr console, x0` prints
  the character with that number, so a character past 127, which is several bytes in the memory,
  needs `write`. A fault is a diagnostic at its instruction, and `.mverify`, ASim's check of the
  memory at the end, gives verdicts. `registers` (with the flags, `pc` and the count of
  instructions) and `memory` (each place the program wrote, by label, and what a `.cache` would have
  held) show the machine that run left; asked alone, they run the program themselves. `listing` is
  the machine code beside its statements, and the data as bytes, made as the text changes.
- **Hover and completion** know the instructions that run, the usual directives, the registers and
  the conditions, in this package's own words (`instructions.ts`; a check assembles each form
  given there), and the names the program defines.
- **ASim's own names.** `console` and `cycles` are operands of `mrs` and `msr` alone: macros before
  the program stand for them, so the text is not touched, and labels may have these names.
  `.mverify` and `.cache` are macros too. ASim's `.breakpoint` is `brk`, and its `.averify` is the
  listing.
- **Input.** ASim's console is polled: `mrs x0, console` reads the next key, or 0. Here text in the
  page's input field is the whole input. Without any, a program waits at that instruction for the
  reader's line (`ctx.input()`, the framework's D97). It reads 0 only after the end of the input.
  Linux's `read` takes from the same input. A program that goes on reading after the end is stopped,
  with a note.
- **Runs at the same time.** Each run has a machine of its own, and they take turns of 40 ms. The
  worker keeps the last machine of four documents, and of each what its last run was given, from
  that run's start.
- **What stops the assembler.** 300 errors, 20,000 uses of macros and repetitions, or no room left
  in its memory (512 MiB): each is said at its place. LLVM alone would read on for minutes, or drop
  the rest of the text without a word.
- **How a program ends.** At `hlt`, `brk` or a branch to itself, as in ASim; at Linux's `exit`; also
  at a `ret` that nothing called, where ASim would start again at address 0. A program that does not
  end is stopped by the package after 20 s, so its registers and memory are still shown; `timeoutMs`
  is 45 s.

**The memory.** The code starts at address 0. Data that is only read follows, then the other
sections, at least 4 KiB of nothing, and a stack of 64 KiB, at whose end `sp` starts. The program
starts at `_start`, else at `main`, else at its first instruction. These are faults with a message: a
store into the code, into an instruction that stands among the data, or into `.rodata`; any address
outside the program and its stack, also of a load or store that only ends there; a full stack; a load
or store through a `sp` that is no multiple of 16; and going on where no instruction is. Code and
data have 16 MiB at most.

**Where it differs.**

- *From a processor:* the instructions above, and no others; of an operating system the four calls;
  the registers start at 0; `hlt` and `brk` end a program, and so does the outermost `ret`;
  `console` and `cycles` exist, and `cycles` counts instructions. The code can be read, like any
  memory.
- *From the GNU assembler,* as LLVM does: a name that was a constant may become a label; forms whose
  result the processor's manual leaves open are errors, not warnings; `x31` is another name of `xzr`,
  with a warning here; a shift by 64 or more goes by its remainder (`1<<64` is 1, not 0). In `b 8` the
  number is a distance for both, and a warning says so. A number known only later (`adr x0, k` before
  `k = 16`) is an address here, by LLVM's linker; GNU's takes it as a distance, and makes a `nop` of
  `b k`. This has a warning too.
- *From the GNU assembler and linker,* here: one text is the whole program, so `.include` and
  `.incbin` find no file and a `.weak` name must be defined; two different sections of code cannot
  share a name; what stands in a section without flags would not be in the memory, and is an error;
  `:got:`, `:abs_g1:` and the like do not link. `.inst` is refused, as what it makes
  was not compared.

**The patch** (`_arm64/asim.patch`) mends faults of the simulator, and nothing else:

| Where | What was wrong |
|---|---|
| `blr x30` | went to the next instruction |
| The condition `nv` | never held; a processor takes it as always |
| Logical constants | some with a pattern of fewer than 64 bits were read as another constant |
| `ldp`, `stp`, `ldpsw` | `xzr` meant `sp`; an address not aligned to the register's size was a fault |
| `ldr Wt, label` | read 8 bytes, a fault at the end of the memory |
| Loads and stores that move their base | the base had moved after a fault |
| `ccmp`, `ccmn` | the immediate 31 became 32; `ccmp` set V wrongly |
| Shifts by a register | the amount was not taken modulo the register's size |
| `udiv`, `sdiv` | a division by 0 stopped the program; the result is 0 |
| `cbz`, `cbnz` | a W register was compared with its upper half |
| `.cache` | `fifo` crashed; `random` could pick a way the cache does not have |

**How it was compared.** `reference.py` makes the comparison, and repeats it for a new LLVM or ASim.
LLVM names a million random words, and the emulator Unicorn 2.1.4 (QEMU's processor) runs up to 300
of each form that LLVM knows for a plain processor: 72,489 words of 313 forms. `reference.ts` runs
them in ASim, as patched, and compares the registers, the flags, `pc` and the memory. 250 forms
differed nowhere; the list leaves out 14 of them, the loads and stores for an operating system
(`ldtr`, `sttr`) and `msr`, which it has by register. The others are atomics, prefetches, pointer authentication and the like, which
ASim reads as other instructions or not at all.
`checks.arm64-reference` keeps a part: two words of each form, 39 programs with their bytes and what they leave,
and 30 statements that must be refused, against what `llvm-mc`, `ld.lld` and Unicorn gave
(`reference.jsonl`). `checks.arm64-asim-tests` runs 21 of ASim's own test programs.

1.0 MB to download (LLVM's assembler 0.83 MB, ASim 48 kB, the workers 34 and 41 kB), 6.7 MB on disk.
Times on a machine of 16 cores with other work on it (the load average beside each), at full speed
and with the browser held to half a core:

| | Load average | From a key to its error, server running | Load, start and first run | Next run | Instructions a second, by loop | Printing 17.8 million characters |
|---|---|---|---|---|---|---|
| Chromium | 79 | 0.11 to 0.13 s | 0.38 s | 6 ms | 6.4 to 9.4 million | 2.3 s |
| Chromium, half a core | 86 | 0.11 to 0.13 s | 0.60 s | 13 ms | 4.9 to 5.9 million | 3.5 s |
| Firefox | 85 | 0.12 to 0.15 s | 0.71 s | 4 ms | 1.6 to 2.8 million | 7.7 s |
| Firefox, half a core | 85 | 0.11 to 0.13 s | 0.84 s | 81 ms | 4.0 to 4.3 million | 5.2 s |
| WebKit | 88 | 0.12 to 0.14 s | 0.66 s | 10 ms | 2.2 to 3.9 million | 5.9 s |
| WebKit, half a core | 86 | 0.13 to 0.28 s | 1.1 s | 9 ms | 2.9 to 4.7 million | 5.0 s |

The machine's other work moves these more than half a core does. The limit of 20 s is more than
twice the slowest print, a program of 18 million instructions.

### L52. Dart: its own compiler and language server, compiled by that compiler (2026-12-22)

**Dart (`dart`)**, 3.14.5, its newest release. BSD-3-Clause; of what it is made with, `yaml` is MIT,
`clock` Apache-2.0, a part of the server MIT (Microsoft's), and `BigInt` holds code under MIT-Wu,
which the author allowed for this. The UTF-8 decoder follows Björn Höhrmann's (MIT), the dates V8's
(BSD-3-Clause). `dart.LICENSES.txt` has the texts.

- **Whose build.** dart2wasm, the SDK's compiler to WebAssembly, and the analysis server are Dart
  programs. nixpkgs' `dart` compiles both from the SDK's sources with dart2wasm itself
  (`_dart/engine.nix`), so the compiler is its own product. Two entries of ours, 310 lines, start them.
- **Not DartPad's way.** The SDK's worker for DartPad (`pkg/dartpad_worker`) compiles to JavaScript
  (DDC), whose integers are JavaScript's numbers: a program of large ones prints other digits, and
  nothing says so. dart2wasm has Dart's 64-bit integers. DDC is in nothing that is shipped.
- **The run.** The compiler stays in the `run` worker and makes a WebAssembly module of each program,
  which runs in a worker of its own. A run ends as `dart` does: when `main` is over and no timer
  waits, at `exit`, or at an error that nothing caught. Stop ends that worker only; during a compile, a
  second or two, it drops the result. After 500 writes the output comes every 40 ms, and a loop
  without end that never waits keeps the last of it. **Amended 2026-12-25 (L76).** After 10,000 (`languages/gather.ts`).
- **`dart:io`** is there as far as a page can give it: the standard streams, the exit code, `sleep`,
  and files in memory by the Dart team's `package:file`, gone after the run. `Platform` has fixed values.
- **An error's calls** are written as Dart writes them, by the browser's stack and the compiler's
  source map: names, lines and columns, without the calls inside Dart's libraries and `package:file`.
  Lines count from the reader's first; a hidden one is `setup.dart`. A long trace is cut in the middle.
- **The editor** is the analysis server over LSP. Each document is a program of its own.
- **A site's own packages** (`libraries`, `sources`) go to the compiler and the server as they are.
  `engine/check.ts` compiles their public libraries when the package is built; an error stops the build.
- **A text nested too deep** for the browser's stack ends the compiler or the server, which Dart cannot
  catch (Chromium: a sum of between 500 and 1,000 terms). Both start again within the worker, and the
  text gets a message (`guard.ts`, `lasting.ts`).

**The patches** (`_dart/*.patch`, 224 lines changed) give the libraries of a program the words of the
VM's commonest errors, its order of futures and what the page offers of `dart:io`, mend `Expando`, let
a program import `dart:io`, and keep its functions apart, so that a trace has their names.

**Compared with native Dart.** `checks.dart-native` runs eight programs here and with nixpkgs' `dart`:
numbers, strings, regular expressions, collections, records, patterns, classes, futures and their
order, streams, timers, files, an error nothing caught. The output is the same, 257 lines.

**Where it differs:**

- What is missing says so: a second isolate, the network, processes, gzip and zlib, a terminal, at run
  time, with a sentence of ours; `dart:ffi`, `dart:mirrors`, `dart:html`, `dart:js_interop` and Flutter as
  an error of the compiler.
- Recursion ends earlier than on a computer: a small function calls itself some 3,000 times in
  Chromium, 8,000 in Firefox and in WebKit 170,000 from `main`, 13,000 after an `await`. The error says
  that a browser gives less stack. A program cannot catch that `StackOverflowError`.
- A program that fills the memory ends with the browser's words, or in Chromium with the whole page.
- These have other words: `NoSuchMethodError`, a wrong type given to a parameter,
  `ConcurrentModificationError`, `JsonUnsupportedObjectError`, some errors of ranges, files and regular
  expressions, and the text of a function, a file, a `RegExp` or the type of a map, set or future.
- These differ in silence: `toUpperCase` of `ß` and `ﬁ` and a final sigma in `toLowerCase`, the last
  digit of `log`, `exp`, `pow` and the trigonometric functions, `int.tryParse` of a hexadecimal number
  past 64 bits, `createSync(exclusive: true)` on a file that is there, a write after `stdout.close()`,
  a zero timer beside timers already due, and `timeZoneName`.
- A trace has no `<asynchronous suspension>` with the callers that wait, and in Safari no lines.

4.8 MB to download: 2.0 MB for the editor (the server 1.6 MB, the libraries' sources 0.4 MB), 2.7 MB
for the run (the compiler 0.9 MB, the compiled libraries 1.8 MB). 14 MB on disk. A browser needs
WebAssembly's garbage collection, `exnref` and JavaScript string builtins; one without gets a message.

Seconds on a machine of 16 cores with other work on it (load average 50 to 58):

| | Editor and compiler start, first hover | First run | Next run |
|---|---|---|---|
| Chromium | 3.5 | 3.0 | 1.1 to 1.6 |
| Chromium, half a core | 5.1 | 4.8 | 2.1 to 2.7 |
| Firefox | 3.9 | 2.7 | 2.0 |
| Firefox, half a core | 7.2 | 3.9 | 3.4 to 4.3 |
| WebKit | 2.7 | 2.5 | 1.9 to 2.4 |
| WebKit, half a core | 6.7 | 5.9 | 3.7 to 4.5 |

`timeoutMs` is 60 s. The browser's process takes 0.6 to 1.1 GiB after 16 runs with the editor.

### L53. C# and F# on .NET's own browser runtime (2026-12-22)

The C# package (`csharp`, aliases `cs` and `c-sharp`) runs C# 15 with Roslyn, .NET's own compiler;
the F# package (`fsharp`, aliases `fs` and `f-sharp`) runs F# 11 with F#'s. Both run a program on
.NET 11 with its whole class library. Compiler, editor and program run in the page, on one thread.

- **Whose builds.** Nixpkgs builds .NET's SDK 11.0.100 from source, and the package takes from it
  Roslyn 5.12 with its services for editors (those of `dotnet format`), F#'s compiler service
  43.13 and core library, the reference assemblies with their documentation, and the trimmer
  ILLink. The disassembler is ILSpy's, 11.2, also nixpkgs' build. One thing comes from
  Microsoft, by hash from NuGet, since nixpkgs builds .NET only for the systems it runs on: the
  runtime pack for browsers (`Microsoft.NETCore.App.Runtime.Mono.browser-wasm` 11.0.1), which
  holds the runtime (Mono's interpreter, one thread), the class library and ICU's data.
- **F# by its own compiler, not Fable.** Fable makes JavaScript, with JavaScript's numbers and a
  part of .NET's library. F#'s compiler is a .NET program, so here F# is what `dotnet run` gives.
- **Two engines, one runtime part.** The packages share the runtime, the class library, the reference
  assemblies and the workers' code (`languages/_dotnet`); the compilers share next to nothing. A
  page with one language does not download the other's compiler. A built directory stores a file
  once by its hash, so a page with both downloads the common 8.5 MB once.
- **A worker and a runtime for each run.** A .NET runtime cannot be cleaned: static fields,
  `Console.Out`, the culture, files, tasks and timers stay. So each run starts one (0.1 to 0.5 s), in
  a worker (`execute.ts`) that Stop and the limit of 60 s end, also in a loop without end. The
  compiler stays in its own runtime, and gets a new one if a program nested too deeply ends it, or
  when it has grown to 1.4 GB.
- **The library is whole; the compilers are cut.** No reader's program reaches the compiler's
  files, so ILLink cuts them to what the server uses. What a program runs on is not cut: a class
  missing at run time would be a wrong answer. A program is compiled against the SDK's reference
  assemblies, as elsewhere.
- **Outputs, each on its own.** `run`; `il`, the instructions the compiler made, linked to the
  reader's lines; F#'s `types`, the signature its compiler infers. The source generators of
  .NET's library (`[GeneratedRegex]`, `[JsonSerializable]`) run in C#.
- **The editor.** C#: Roslyn's diagnostics with their codes, hover with .NET's documentation,
  completion, signature help and formatting. F#: the same from its compiler service, without
  formatting, which the SDK does not have (Fantomas is a project of its own). References, rename and
  imports are in L150.
- **Waiting on one thread** (`host/Waits.cs`). .NET's browser library refuses to wait
  (`task.Result`, `Monitor.Wait`) or stops for ever (`Async.RunSynchronously`). Here the
  waiting thread does the work it waits for: the pool's tasks and the timers that are due. A task that
  sleeps with a lock, mutex or semaphore keeps the others out. A wait that nothing could end ends the
  run, and says so.
- **Hidden lines** of a page have numbers from 1,000,001 for the compilers (`#line`, `# 1`), so
  messages and traces count the reader's lines and name a hidden one as `hidden code`.
- **What is changed in .NET**, at build time:
  - `bundle.ts` makes one classic script of .NET's loader modules, so that a run can have a fresh
    copy, and drops the loader's demand for `crypto.subtle`: a sandboxed frame is no secure context.
  - `patch/native.ts` repairs a fault of Mono's interpreter in its WebAssembly file: optimized
    code could jump to the start of its method. F#'s compiler hung on it at its fourth compile.
    `checks/jumps.cs` shows the fault.
  - `patch/Patch.cs` turns some methods of the class library to the package's own
    (`host/`), each named beside its replacement; a release whose methods differ fails the build. They
    are the waits; the console, which has no browser version (`Console.ReadLine`, colours, a
    redirected input); lines in traces, which the browser's library never looks up; the depth of the
    stack, which the runtime measures on the wrong one, so that the compilers ended where they now
    refuse; what is missing, by name; and .NET's own report of an unhandled exception.
  - The DTDs of XHTML 1.0 and RSS 0.91 that `XmlPreloadedResolver` carries are left out, for their
    terms. A program that asks for them gets a plain error.
- **Compared with the SDK.** `csharp-results` and `fsharp-results` run twelve programs here and
  natively and want the same output, errors, traces and exit code: records, patterns, generics,
  spans, LINQ, async, `decimal`, formats in twelve cultures, time zones, JSON, regular expressions,
  the console, exceptions. The native side uses ICU 72, as .NET's browser data does. What differs:
  - The culture is `en-US` for every reader. .NET's cut of ICU's data lacks the names of time zones,
    and dates in calendars other than the Gregorian (`fa-IR`) and a few names and separators
    (`fr-CH`, `ar-EG`, `zh-CN`, `ko-KR`) differ from a full ICU. A newer ICU than 72 writes a
    narrow space before AM and PM.
  - The last digit of some functions (`Math.Cbrt(27)` is 3, natively 3.0000000000000004), and what
    C# leaves open: `(byte)259.7` is 3, natively 255; a static field can get its value earlier.
  - `nint` has 4 bytes, `Vector<int>.Count` is 4, `Environment.ProcessorCount` 1, and the operating
    system is called "Other".
  - A failed cast says "Specified cast is not valid." without the types.
  - What is missing throws and is named: `new Thread(…).Start()`, processes, sockets, AES, RSA, ECDSA
    and Brotli's streams (`PlatformNotSupportedException`), `HttpClient`, MD5 (as .NET throws it).
  - A task that sleeps or computes holds up the code that waits meanwhile, and a note says so. That
    code cannot cancel it, and its `Monitor.TryEnter(l, 10)` gets a lock that natively is still held.
    A task that waits for that code in turn ends the run, such as one at a full `BlockingCollection`.
  - The stack is 1 MB: some 10,000 nested calls of a small method. Past it the run ends with
    `Stack overflow.` and the innermost frames, without their lines. Memory ends at 2 GB with
    `Out of memory.`
  - A program ends with its `Main`, as elsewhere. Tasks it left that never began would have had a
    thread of their own natively; the run says how many there were.
  - Also: `while (!done) {}` never ends; a sleep keeps a processor busy; `Environment.StackTrace` has
    no lines; a failed `Debug.Assert` shows .NET's own frames; `[MethodImpl(Synchronized)]` keeps no
    task out; F#'s `--tailcalls+`, for the small stack, takes some frames from a trace; there is no
    `#r` or `#:package`, and so no type provider.
- **A site's own libraries.** `libraries` takes NuGet packages, `sources` the site's own code; both
  are compiled against, run with and known to the editor. The build stops at a package that needs an
  assembly, type or method the browser's .NET lacks, or has no IL (`patch/Check.cs`).
- **Size.** C# is 15.5 MB as downloaded: the compiler 5.9, the class library with ICU's data 6.5, the
  runtime 1.0, the reference assemblies 1.0, their documentation 1.1. F# is 15.5 MB: the compiler
  4.8, its core library 1.0, the rest as C#'s. The editor alone takes 9 MB, the run alone 14 MB.
  Files are packs of assemblies, stored uncompressed and compressed by the host, so a package takes
  70 MB on disk. The compiler and the library are over 16 MiB, so the framework stores each in two parts,
  which hosts compress as they do the whole.
- **Times**, on a machine others used too (load 31 to 45), so upper bounds. Half a core is a CPU quota
  on the browser and the test's driver together:

  | | Chromium | Firefox | WebKit |
  |---|---|---|---|
  | C#: first run | 2.4 s | 2.6 s | 2.6 s |
  | C#: next run | 0.3 s | 0.3 s | 0.3 s |
  | F#: first run | 3.9 s | 4.5 s | 4.4 s |
  | F#: next run | 1.5 s | 1.5 s | 1.6 s |
  | half a core, C#: first run | 9.1 s | 12.7 s | 11.3 s |
  | half a core, C#: next run | 0.8 s | 1.0 s | 1.3 s |
  | half a core, F#: first run | 13.7 s | 17.7 s | 15.1 s |
  | half a core, F#: next run | 2.4 s | 4.0 s | 3.2 s |

- **Memory.** All of the browser's processes together (proportional set size), with both workers and
  after three runs and a hover: 0.7 GB for C# and 0.8 GB for F# in Chromium, 1.1 GB for either in
  Firefox, 0.9 and 1.0 GB in WebKit.
- **C#'s grammar** ships as its source only: some of its patterns call themselves (`\g<…>`), which the
  framework's compiled form does not hold, so the highlighter translates it in the page.
- **Licences.** .NET, Roslyn, F#, ILSpy, Humanizer and Emscripten's library are MIT or Apache-2.0,
  LLVM's Apache-2.0 with its exception. The notices of .NET and Roslyn name the rest; all lie beside
  the files. PSF-2.0 is one function in F#'s compiler that comes from Python's, `LicenseRef-RFC-3492`
  (the Internet Society's notice) .NET's Punycode.

Checked by conformance, the examples, `<id>-input` (also that one run leaves nothing for the next),
`<id>-behaviour`, `<id>-results`, `<id>-libraries`, unit tests, and the specs in three browsers.

### L54. Fortran on LLVM's Flang (2026-12-22)

The Fortran package (`fortran`, aliases `f90` and `flang`) compiles the reader's program to
WebAssembly in the browser, with LLVM's own Fortran compiler, Flang 23.1.8, and runs it there.

- **Flang, not LFortran.** LFortran has a build for the browser of its own, and a package on it was
  finished first. Then both ran two sets of programs, against what gfortran prints:

  | | gfortran 16.2 | Flang | LFortran 0.71 |
  |---|---|---|---|
  | 437 programs: the same result | 437 | 387 | 381 |
  | 290 of a second author that run: the same result | 290 | 270 | 237 |
  | 95 of the second author that gfortran's checks end: not ended | 0 | 4 | 50 |

  "The same" leaves out blanks and last digits. LFortran printed wrong results without a word in
  correct programs, and took patches of ours for many more; of Flang no such result was found. What is
  not the same is the clock, random numbers, a compiler's name, `Inf` for `Infinity`, values never set,
  three faults of gfortran's own and the refusals below. Of the 4 that are not ended, two are correct
  programs, which gfortran ends by a fault of its own.
- **Whose build (L47).** LLVM's release, for WASI, with patches others maintain: YoWASP's, as in C
  (L34), and webR's (`github.com/r-wasm/llvm-project`, the branch `wasm`), which teach Flang to compile
  for a machine of 32 bits. Nobody publishes Flang itself as WebAssembly. Our patch (`flang.patch`,
  76 lines) builds it as one program with lld and without its driver, which starts processes, and mends
  what goes wrong on 32 bits: `c_size_t` and the kinds beside it, `nint` to 64 bits, the texts a
  `bind(c)` procedure gets, arrays of more than 4 GB, which got a part of their size without a word. One
  fault is Flang's everywhere: a power of 128-bit integers was computed with 8 bits.
- **What is shared with C:** the release's archive, YoWASP's patch, the options, the WASI SDK's clang
  and library, and the worker's WASI host, commands and listings (`languages/cc`). LLVM's own
  libraries are compiled again: Flang needs MLIR in the same build, and C's package would wait for it.
- **Our own code** beside it, 384 lines with their comments (`compiler/checks.cpp`, `driver.cpp`,
  `runtime/support.c`), which the author allowed on 2026-12-22, adds to a program in Flang's own form
  (HLFIR), before Flang compiles it. It generates no code: it puts calls and comparisons in, with
  Flang's own builder.
  - *The checks.* Flang has none in a program, only in its library. Here a program ends, with the
    line, the name and the numbers, at an index, section or substring outside its variable;
    at arrays of different shapes in an assignment, an expression or `where`; at a pointer or
    allocatable without a target, also as an argument; at a pointer to more elements than its target
    has; at a division of integers by zero; and where a local array finds no memory.
  - *Internal procedures as arguments.* Flang writes a small function for each at run time, which
    WebAssembly cannot. Here each such procedure has 16 ready, so 16 calls of its host can have passed
    it on at a time; a program that needs more ends with a message.
- **What stays silent**, as far as it was found:
  - a variable or an allocatable's elements without a value yet (gfortran is silent too), a pointer
    never set, which may point anywhere, `select type` of a polymorphic pointer never set;
  - an `optional` argument that is absent and used: `present(x) .and. x > 0` is common, asks for both
    sides, and works with other compilers;
  - an overflow of an integer, and `ishft` by more bits than there are;
  - an argument with fewer elements than the procedure declares for it (gfortran is silent too);
  - a pointer to what was deallocated through another.
- **What Flang has not got** is an error at its place, in the editor too: "Flang cannot compile this
  yet: parameterized derived types" (those with length parameters), and the same for coarrays,
  `ieee_get_status` and the Bessel functions of `real(16)`. `real(10)` is an error of its own.
  `execute_command_line` is refused: there are no commands. WebAssembly rounds in one way and keeps no
  record of exceptions: `ieee_support_flag` is false, and a program that asks for a flag or sets a
  rounding is refused. Directives of OpenMP are comments, and there are no threads.
- **`real(16)`** works, with the digits gfortran's has. The C library has `exp`, `log`, `pow` and 19
  others for it, real and complex, with the digits of 64-bit numbers only; they come from openlibm
  (OpenBSD's), for the program and for the constants Flang computes. `erfc_scaled` alone is right to 16
  digits. The arc functions of complex numbers, the C library's, have 4 digits right in 32 bits and 13
  in 64.
- **Not optimized** (`-O0`), as in C: with `-O1` a recursion without end became a loop without end, and
  LLVM removed a division by zero before anything could find it. A page spends its time in the compiler,
  and the difference is small: a product of 300 × 300 matrices and a sieve of 20 million numbers take
  1.3 s together, 0.8 s with `-O1`. A site's libraries are compiled with `-O2`.
- **A program** has 1 GB of memory, a stack of 8 MB, files in memory (64 MB) that go with it, a clock in
  UTC. Its nested calls end where the browser's do: 5,000 deep and not 10,000 in Chromium, 10,000 and
  not 20,000 in Firefox, 20,000 and not 40,000 in WebKit. `STOP` with a number, `ERROR STOP` and a check
  end it as `error`.
- **Input.** `stdin` and `argv`. Without an input text the program asks the reader for each line, where
  the browser can suspend it (JSPI); elsewhere it is at the end of its input.
- **Four listings** besides the run, each on its own: `tree`, Flang's syntax tree; `hlfir`, the program
  in Flang's form; `llvm-ir`; `wasm`. They show the program without our checks.
- **The editor** is the same compiler in a worker of its own: every error and warning with its place;
  hover with the declaration, and for Fortran's own procedures the names of their arguments, read
  from Flang's source (`names.ts`); definitions, highlights, and completion, also of components after
  `%`. A syntax error hides the errors after it: Flang stops at parsing, and the names are then those of
  the last text it could parse. There is no rename and no Format: Flang has neither.
- **Hidden lines** of a page are named `hidden lines` in messages, and the reader's count from 1.
- **A site's own libraries** (L61). `libraries` takes sources in the layout of Fortran's package manager,
  `sources` a file or directory of the site's own. The build compiles them with this Flang, in
  the order of their `use`, to module files and objects; lld takes those a program needs.
  `functional-fortran` 0.6.1 is 68 kB to download.
- **Size.** 12.8 MB as served: `flang.wasm`, Flang with lld, 11.2 MB of it (72 MB as it is), Fortran's
  modules with Flang's and the C library 1.5 MB. Both workers use the same files.
- **Times** in seconds from the loopback, on a desktop (load 4), and in brackets on half a core:

  | | Chromium | Firefox | WebKit |
  |---|---|---|---|
  | start | 0.8 (2.9) | 0.8 (11) | 2.7 (19) |
  | first run | 0.3 (1.4) | 0.1 (1.3) | 0.1 (2.2) |
  | next runs | 0.1 (0.4 to 0.7) | 0.1 (0.8) | 0.1 (0.5 to 0.9) |
  | hover | 0.0 (0.2) | 0.0 (0.1) | 0.1 (0.1) |

  The browser's processes together take 0.7 GB in Chromium, 1.6 in Firefox, 1.5 in WebKit. 200 runs in
  a row in one worker, every tenth with an array of 200 MB, take 90 to 110 ms each, and Node.js stays
  at 830 to 855 MB. Two at once take 180 ms.
- **Licences.** Flang, its runtime, MLIR and webR's patches are Apache-2.0 with LLVM's exception, as LLVM
  is. openlibm's functions are ISC, SunPro and BSD-2-Clause. The rest is as in C.
- **To watch.** Flang does not support machines of 32 bits and tests none: a new release may bring new
  faults there, so the version moves with both sets of programs run again.

Checked by `fortran-conformance`, `fortran-behaviour`, `fortran-libraries`, the
unit tests of `languages/fortran` and the spec in three browsers.

**Amended 2026-12-24 (L72).** The manifest did not declare `input`, so a page never asked. The `run`
worker now has two variants, as Zig's has (L43).

### L55. clingo and MiniZinc, each from its own sources (2026-12-22)

Two languages of constraints whose tools are C++ commands that hold their thread until they end.
`clingo` is answer set programming with clingo 5.8.3 (gringo, clasp 3.4.2, Lua 5.4). `minizinc` is
MiniZinc 2.11.1 with four solvers inside: Gecode 6.6.2, Chuffed 0.14.0, HiGHS 1.16.1 and Cbc
2.10.13. Both run on one thread, without a SharedArrayBuffer.

- **Whose build.** Each project has a browser target of its own: clingo in its CMake build
  (`CLINGO_BUILD_WEB`), MiniZinc in the build of its npm package. The published ones (`clingo-wasm`,
  by others, with clingo 5.8.1; `minizinc`) were measured first in a worker of the frame, in three
  browsers: they start and solve there. The packages build the same sources by the same options
  with Nix, for the newest clingo, for WebAssembly's own exceptions, which both throw in ordinary
  work, and for the calls below.
- **No patch.** Two settings are ours: `-DEMSCRIPTEN` for clingo, a macro that it asks for and
  that Emscripten no longer defines, without which its last error is in a thread-local variable
  that traps; and a newer `config.sub` for Cbc's build, whose own does not know Emscripten. Cbc and
  its four libraries are under the EPL-2.0, which rule 7 takes only unmodified: they must stay so.
- **The calls.** `languages/<id>/playground.cpp` is the command itself, as its own `main` starts it.
  clingo's also reports each answer set as data (its command line has no such output while it
  solves; `--outf=2` prints at the end). MiniZinc's reports itself (`--json-stream`), and has one
  more call, which checks a model without solving it.
- **A worker for each run.** The run worker starts `solver.js` for each run and ends it with the
  run (`languages/command.ts`). A search holds its thread, so nothing else can stop it at any point;
  runs of several playgrounds go on side by side and share nothing. The compiled module is passed
  along: a whole run of a small program takes about 50 ms with clingo and 0.3 seconds with MiniZinc.
- **Outputs.** Each alone, all of one run (`languages/shared-run.ts`): an output that asks while the
  run goes on, or after it, gets what the run has said.

  | clingo | | MiniZinc | |
  |---|---|---|---|
  | `run` | the command's text | `run` | the command's text |
  | `answers` | each answer set, a column for each predicate; the last one a table for each predicate | `solution` | each solution, a column for each variable; the last one's arrays as tables |
  | `optimization` | each better cost, with its time and the bound | `optimization` | each better objective, with its time |
  | `statistics` | `--stats` | `statistics` | the compiler's and the solver's |
  | `ground` | the ground program (`--text`), a run of its own | `flatzinc` | the model the solver is given |
  | `graph` | each answer set as a graph (L147) | `drawing` | what the model draws (L130) |

  A table has at most 1,000 rows, fewer where they are wide, and says what is left out. Where the
  last row is the best one, it is always there.
- **What is said beside the tool's text.** A sentence of this package's says no more than the tool
  reported (`languages/<id>/found.ts`, whose unit test is a table of reports and sentences).
  "Optimal" and "all" come from the status that ends a search; with `--relGap` or `--absGap` the
  solver gives the same status to a solution that is only near enough, so the gap is named. "No
  answer set" is said of what clingo searched, which a bound or an assumption may narrow. After
  several `solve` calls of a script, clingo's end is only that of the last one, so the calls are
  counted and no more is said; with `--opt-mode=enum` the last answer set is not called the best. An
  error in the arguments is a failed run. Gecode warns in the first output of variables without bounds, and Chuffed says nothing of its
  own range, -500,000,000 to 500,000,000: both stand beside each sentence about the result.
- **After a Stop** nothing of the run is kept: the host asks for no other output then (L60). The first
  output keeps what it printed, and the tables stay those of the run before.
- **Input and arguments.** clingo reads the input as a second file. MiniZinc takes it as the
  model's data, in its own notation or as JSON. The arguments are the command's own.
- **Limits.** 60 seconds, unless the reader's `--time-limit` says otherwise. The tool then ends its
  search by itself, with the best it found, and the tables say that it is not proven; with MiniZinc
  the first output says it too, as the command has no word for it. Cbc reads its limit from the
  processor's time, which Emscripten always gives as the same: `playground.cpp` defines `getrusage`
  by the clock. Where the tool does not come to look at the clock (clingo while it grounds, MiniZinc
  while it compiles), the worker is ended 3 and 5 seconds later, and the first output says what was
  found. A module has at most 1 GB (clingo) or 2 GB (MiniZinc); a full one ends the run with an
  error, and the next run starts afresh, as every run does.
- **The editor.** The tool reads the document and does not solve: clingo's syntax errors and unsafe
  variables, MiniZinc's syntax and type errors, each at its place. Hover, completion and definition
  know the document's own names, with the comment above each; clingo's directives and theory atoms
  have a sentence of this package's, and MiniZinc's library what its sources say of each function.
- **As the native command.** The first output is the command's own text. `clingo-native` compares it
  with the native clingo of the same version on clingo's own tests and the examples: 67 programs,
  no difference. `minizinc-upstream` runs MiniZinc's own tests, 1,112 models with their right
  answers, each with one of the solvers it names. With all of them (2,162 runs) none is answered
  wrongly and Gecode refuses 12. Two tests are left out for Gecode, and the check says why; tests of
  other commands than a solve, of a second model or of a file are left out too. The text was also
  compared once with a native MiniZinc 2.11.0 on Cbc, 326 models: 309 are the same, and the others
  have another solution as good, another last digit of a float, a change of 2.11.1, or a regular
  expression, which that native build does not take. Known differences:
  - The Gecode inside MiniZinc has fewer constraints than Gecode's own command, which a native
    install uses: it refuses `pow` with a variable exponent and `<` between sums of floats, and has
    no `--restart`. HiGHS and Cbc take both constraints.
  - Chuffed takes no floats, and gives up on `pow` with a variable exponent where the base may be
    negative, or the exponent 0 or less. A variable without bounds has only the values from -500,000,000 to 500,000,000, so a model that
    needs others has "no solution", or a wrong best one.
  - The solvers call such a refusal a bug of theirs, in the words of the native command. The first
    output adds that it is a limit of the solver, and names the others.
  - `include "gecode.mzn"` alone is an error inside MiniZinc's library, natively too: the copy for
    the Gecode inside lacks an `include`. After `include "globals.mzn"` it works, without
    `relax_and_reconstruct`, which is ignored with a warning.
  - Gecode optimises over floats by the smallest steps a float has, natively too, so the search
    does not end: a model with floats wants `--solver highs` or `--solver cbc`.
  - The command prints the data of the drawings of `ide/vis.mzn` as JSON between the solutions. Here they are in the
    output Drawing alone. A model that has no other `output` gets its values printed, as one without any.
  - Past 1,000 solutions, or better solutions, only one a second and the last are printed; all are
    counted, and the text says so.
- **Sizes and times.** clingo is 0.7 MB compressed (2.7 MB unpacked), MiniZinc 4 MB (23 MB). In
  milliseconds, on a machine with a load of about 55; "half a core" is a limit on the whole
  browser. The runs are the package's examples.

  | | language server | first run | next runs |
  |---|---|---|---|
  | clingo, Chromium | 311 | 156 | 64 |
  | clingo, Firefox | 456 | 43 | 51 |
  | clingo, WebKit | 333 | 89 | 35 |
  | clingo, half a core, Chromium | 407 | 253 | 116 |
  | clingo, half a core, Firefox | 683 | 84 | 91 |
  | MiniZinc, Chromium | 916 | 1,227 | 290 to 480 |
  | MiniZinc, Firefox | 1,684 | 423 | 310 to 670 |
  | MiniZinc, WebKit | 907 | 720 | 230 to 570 |
  | MiniZinc, half a core, Chromium | 1,531 | 3,454 | 480 to 1,790 |
  | MiniZinc, half a core, Firefox | 3,295 | 1,321 | 1,000 to 2,610 |
- **Not there.** For clingo: Python in `#script` (clingo says so itself; Lua is there), threads
  (`--parallel-mode`), `#include` of anything but `<incmode>`. For MiniZinc: a second model or a
  solution checker, files that a run writes, solvers outside the module, and threads (`-p`).

Checked by the unit tests, the conformance kit and the examples of each, `clingo-native`,
`clingo-limits`, `minizinc-upstream`, `minizinc-limits`, and the spec of each in three browsers.

### L60. The lock moves to framework 1c0452c: one text of what a program prints (2026-12-22)

- **Lock.** `paidia` moves to the framework's `1c0452c`: what a program prints is one text, and
  `print()` sends it (D177); an output's parts, and groups of outputs (D174); a site's choice of
  variants; an interrupt word (D165); images of pixels (D168); a diagnostic's code as a link (D169).
  `@paidia/core` no longer depends on `@codemirror/lint`, so both npm locks were written again, and
  only its entries went.
- **Streaming on `change`.** The items of an answer now follow those that were streamed, so an
  answer must not repeat them. No output here streams on `change`, so nothing changed.
- **One text.** A worker's own line would now join a line the program left open. What a worker says of
  how a program ended has an `id`, which keeps it apart (ARM, BQN, C, C++, ClojureScript, Lua, PHP,
  Scheme, Uiua, clingo, MiniZinc), and Scheme starts a form's value on a new line.
- **Input.** `ctx.input()` now reads the page's text first and asks the reader only where there is
  none. ARM's own code for that is gone. Go took an empty text for the whole input, and now asks.
- **Stop** ends the whole run: the outputs still to come are not asked for, and keep the run before.
  ARM's `registers` is thus not asked to run a stopped program again, and clingo and MiniZinc no
  longer keep a stopped run for a second, which a new press for one table alone could be shown.
- **On a remote** the framework's Node comes without npm, and so without Bash. Rocq's jail holds no
  shell now. Lean's has the one that its C compiler's wrapper names.
- **The browser tests** open each page with the framework's `openPage`: `page.goto` can wait for ever
  in WebKit on a loaded machine.
- **Files marked `lazy`.** `assemble` takes the mark, so C++'s modules are marked in its source, no
  longer by an edit of the built manifest. The framework still loads every file at a worker's start.
- **Left as they are:** each package's own gathering of prints, which `print()` could replace, and
  outputs that could declare `parts`. **Amended 2026-12-25 (L75).** The gathering that several packages
  shared is gone, and Lua's. **Amended 2026-12-25 (L76).** So are the others that never earned a write back.

### L57. Rzk and Twelf (2026-12-22)

Two proof assistants, a package each.

#### Rzk

Rzk is a proof assistant for synthetic ∞-categories: a type theory with cubes, shapes and extension
types. The package is Rzk 0.11.6, its newest release (BSD-3-Clause).

- **Whose build.** Rzk's library on GHC's own WebAssembly backend (ghc-wasm-meta's GHC 9.12), which
  Rzk's project uses for its own playground, no patch. That build, `rzk-js`, has the checker alone.
  The one here has the language server too, behind a `Main` of ours
  (`languages/rzk/haskell/Main.hs`): it takes `lsp` 2.7, the last version that does not need a
  network socket. 95 Hackage packages, each by hash.
- **One module, two workers.** `check` serves the outputs and `lsp` the editor. Each run starts an
  instance of its own (about 10 ms, 11 MB), and so does each document in the editor, so nothing of
  one run or one document reaches another, also after an error, a full memory or a stop.
- **Outputs**, each its own:
  - *Check* (`run`) is Rzk's default checker, with what `#compute` answers. A hole is not an error
    here, as with Rzk's `--allow-holes`: the check says how many are left, each marked in the text.
    It also says how many postulates the text takes without a proof, which Rzk does not. An `#assume`
    does not count: Rzk makes it an argument of the definitions that use it.
  - *Goals* gives a hole's goal, cube variables, topes and variables as the goals kind: the hole
    at the cursor, or else each one, and the file's errors after them.
  - *Diagrams* draws each definition that maps from a cube or a shape. The library's classic checker
    draws them, the only one of its two that can, so an error there may be worded otherwise than in
    Check. The worker adds the style that Rzk's documents give for its SVG, in the page's colours.
- **The editor** is Rzk's own language server: errors and holes, hover, completion, definitions,
  references, symbols, semantic tokens and formatting. The worker adds Rzk's commands and the
  names bound in the text to completion, and offers the names it last knew while the text does
  not parse.
- **Against native Rzk** of the same version and source, on 434 programs (its test suite, its
  documents, its two benchmarks and the examples here): every diagnostic, place, hole and computed
  term is the same. `rzk-upstream` runs the 356 cases of its test suite with the verdicts they
  state. What differs from `rzk typecheck`: holes and postulates, as above, and a message ends after
  10,000 characters. Rzk prints the term at each level around an error, a megabyte for 520 nested
  applications and more than the framework lets through for 5,000.
- **Limits.** 512 MB of heap, past which the run says so. No case comes near; a normal form that
  doubles with each step does, after about half a minute. `timeoutMs` is 60 s for each definition.
- **Stop** ends the run at once. Rzk's runtime works in turns with the worker's other work, so the
  worker hears it, and a run of another playground goes on.
- **Hidden lines.** Of the commands before the reader's code only the errors are shown: no answer of
  a `#compute`, no goal and no diagram. How many holes and postulates they have is said, since
  what the reader proves may rest on them.
- **One file.** Rzk's projects have several, in one scope. The framework gives a run its other
  files but not the language server, so the package takes none and the description promises none.
- **No stdin, argv or long print**: Rzk runs no program.
- **Sizes.** 1.9 MB to download, 13 MB on disk; `rzk.wasm` is 12.6 MB, 1.9 MB compressed.
- **Times** (2026-12-22, in seconds, load average 55 on 16 cores), for the example "Arrows and
  triangles". "Start" is both workers ready.

  | Browser | Start | First | Again | Half a core: start | First | Again |
  |---|---|---|---|---|---|---|
  | Chromium | 0.8 | 0.1 | 0.1 | 0.7 | 0.2 | 0.2 |
  | Firefox | 1.0 | 0.1 | 0.1 | 1.7 | 0.2 | 0.1 |
  | WebKit | 1.4 | 0.2 | 0.1 | 3.4 | 0.6 | 0.2 |

Checked by the unit tests (places, messages, goals, diagrams, completion), `rzk-conformance`,
`rzk-examples` (the outputs, runs at the same time and after a stop, the editor), `rzk-upstream`
and the spec in three browsers.

#### Twelf

Twelf implements the logical framework LF: a logic or a programming language is a signature of
typed constants, and a theorem about it is a relation that Twelf checks to be total. The package is
the main branch's commit `4224d07` of 2026-09-08 (BSD-2-Clause), which calls itself 1.7.1: the last
release, 1.7.1, is of 2011 and has no WebAssembly build.

- **Whose build.** MLton's own target `wasm32-wasi`, in its release 20241230, on the file list of
  Twelf's own WASI build. Two lines of Twelf are patched. `loadString`, which its WASI build calls,
  read the body of a `%sig` twice and then failed, where `loadFile` goes on after it. And an error
  that ends a check gets a mark: Twelf hands it over like any other message, and some, such as
  "Family plus has no worlds declaration", do not say that they are one. Ours is the interface
  (`languages/twelf/sml/paidia.sml`): Twelf's own gives what it prints whole, at the end, and has
  nothing for an editor. nixpkgs has no MLton for that target, so MLton's makefile builds its
  runtime and Basis Library for it, with GMP. One flag is ours, `-fwrapv-pointer`: the C that this
  MLton generates relies on what clang 20 no longer keeps.
- **Licences.** MLton's runtime is `HPND`, its Basis Library also `SMLNJ` (both allowed for a
  bundled toolchain by the author, 2026-12-22) and MIT; gdtoa is `dtoa`, GMP LGPL-3.0-or-later.
- **One module, two workers**, as for Rzk. Twelf keeps its signature in global tables, so each run
  and each check of the editor gets an instance of its own, in some milliseconds.
- **Stop.** Nothing can interrupt Twelf inside a declaration, and a search may never end. So each run
  has a worker of its own (`languages/nested.ts`, which ClojureScript uses too), and Stop or the
  time limit ends that one alone: a run of another playground goes on. A run of three declarations
  takes 0.05 s with its worker's start, 0.2 s on half a core, so none is kept ready.
- **Where an error is.** Twelf gives some errors no place. They are marked at the declaration that
  Twelf had read last, which its lexer says: it reads a line when the parser needs it.
- **Outputs**, each its own:
  - *Check* (`run`) is all that Twelf prints: each declaration with what it reconstructed, the
    answers and the theorems.
  - *Answers* is the part of `%query`, `%fquery`, `%querytabled` and `%solve`.
  - *Theorems* is the part of `%mode`, `%worlds`, `%total`, `%covers`, `%terminates` and the like.
- **The editor** checks the text as one types, with Twelf itself: errors with their places, the
  constants with their types for hover, completion and definitions. It never searches: a `%query` is
  checked for its types alone; `%solve`, `%fquery`, `%prove` and `%establish` are left to Run. A
  use of a constant that a `%solve` defines gets a note that says so.
- **Against native Twelf** of the same commit, on 1,203 programs (its tests, examples and exercises,
  five of ours, then the code of its wiki): the text, the verdict, each error and its place are
  the same, and each program that fails has an error that says why. `twelf-upstream` runs the first
  673. Left out: seven lists of files whose searches native Twelf does not end in a minute either.
- **What is refused.** `%trustme`, `%assert` and `%thaw` need Twelf's flag `unsafe`, which is off,
  as in Twelf itself. The page's error says that.
- **Limits.** `timeoutMs` is 20 s from one declaration or answer to the next; the longest wait in
  Twelf's own programs is 3 s. 2 GB of memory, past which the run says so: a search that goes ever
  deeper may reach it first. A term nested 40,000 deep is checked in every browser: MLton keeps its
  stack in its own memory. In the editor a definition whose normal form doubles without end leaves
  the page's Twelf editors without marks for a minute, until the framework restarts their worker.
- **Hidden lines** before the reader's code are checked as a text of their own, in the same
  signature: only their errors are shown, no declaration and no answer. A declaration, a `%sig` or
  a comment that begins in them ends in them, or Twelf finds an error there.
- **An exception in Twelf's own code** ends the check with its name, as in native Twelf
  (`%where` in a `%struct` raises `Match`).
- **One file.** `sources.cfg`, Twelf's list of files, has no place in a playground, as for Rzk.
- **No stdin, argv or long print**: Twelf checks and searches, and runs no program that reads.
- **Sizes.** 0.8 MB to download, 5.2 MB on disk; `twelf.wasm` is 4.9 MB, 0.7 MB compressed.
- **Times** (2026-12-22, in seconds, load average 55 on 16 cores), for the example "Types and
  evaluation".

  | Browser | Start | First | Again | Half a core: start | First | Again |
  |---|---|---|---|---|---|---|
  | Chromium | 0.4 | 0.8 | 0.1 | 0.4 | 1.7 | 0.4 |
  | Firefox | 0.6 | 0.1 | 0.1 | 0.8 | 0.2 | 0.1 |
  | WebKit | 0.5 | 0.3 | 0.1 | 0.8 | 1.0 | 0.5 |

Checked by the unit tests (messages, places, the outline), `twelf-conformance`, `twelf-examples`
(the outputs, runs at the same time, one that is stopped, a full memory, the editor),
`twelf-upstream` and the spec in three browsers, which stops an endless search too.

### L56. Abella and Elpi, by OCaml's WebAssembly backend (2026-12-22)

Two programs in OCaml whose own projects compile them for the browser. Each is built here from its
release with nixpkgs' OCaml 5.5, by wasm_of_ocaml, and by js_of_ocaml for a browser without
WebAssembly's garbage collection. Neither needs a thread, a network or evaluated JavaScript.

**Abella (`abella`).** Abella 2.1.0.2, a proof assistant for languages with binders.

- **Whose build.** Abella's library, which its own web page also runs, with an adapter of this
  package (`languages/abella/playground`) in the place of that page's.
- **`poll.patch`.** Normalization, which every search does, calls a function now and then, so
  that a command that takes too long ends with a message. Abella has a time limit only where
  OCaml has signals.
- **`names.patch`.** The counters behind the names Abella makes up (`?4`) can be read and set:
  its own snapshots leave them out, and a text printed other names each time it was checked.
- **Steps and goals** are the framework's, as Rocq's are (D95): a command on or back, or to the
  cursor; the goals where the proof stands or at the cursor, each name with its detail. The state
  after each command is a value that is kept, so a step back or an edit runs nothing before it
  again.
- **Three outputs, each on its own.** `goals`; `run`, which says what `Query` and `Show` answer
  and how many theorems are proved; `theorems`, a table that follows the text. All three and the
  editor read the same states: nothing is checked twice. No group is offered.
- **Checking stops at the first command that fails,** as the command `abella` does, and at
  `Quit`. A theorem whose proof is not finished there or at the end is an error at its name.
- **Time.** A command has 3 s while the reader types, 15 s for the goals and 50 s on Run. One that
  takes longer in the editor is an information that says to press Run. A press of Run tries again a
  command that took too long.
- **A term nested too deeply** (`s (s (s …))`) fills the browser's stack, and a message at the
  command says so.
- **Files.** `Specification` and `Import` find the page's files, and `Specification` also the 33
  specifications of Abella's own examples by name; pointing at the name shows the text. A fault in a
  file is an error at the command that reads it, in Abella's words: only a typing error in a `.mod`
  names the file and the line.
- **Left out.** The notes `Reading specification` and `Importing`, and writing a compiled file.

**Elpi (`elpi`).** Elpi 4.1.3, a λProlog with constraints.

- **Whose build.** Elpi's web runner (`webrunner/`): its interface for JavaScript, and elpi-lsp,
  its language server, with the driver for a worker. The grammar is that of its VS Code extension.
- **`web.patch`.** That interface finds only the first answer; the patch adds the REPL's loop over
  all of them, the program's input and output, and files to read. Elpi's builtins that open a file
  or run a command now ask functions a host can set. A channel that a program closed stays closed:
  the backends' runtimes read and wrote on.
- **`integers.patch`.** An integer of OCaml has 63 bits natively, 32 in JavaScript and 31 in
  WebAssembly, and wraps in silence: `X is 100000 * 100000` was negative. The patch keeps a
  program's integers in 64-bit ones, cut to 63 bits, so each result is the native one. `truncate`,
  `floor` and `ceil` of a float that is not a number, or that 64 bits do not hold, give 0, as the
  command does on x86-64: OCaml leaves that result open. The keys of `std.int.set` and
  `std.int.map` stay OCaml's own: one of 2^30 or more (2^31 in the JavaScript variant) is an error
  that says so.
- **`stack.patch`.** Elpi goes through a list with a call for each element where it copies a term
  (also for the rules of a constraint), substitutes in it, or passes it to a builtin: `std.rev`
  filled Chromium's stack at some 2000 elements. The patch does these in a loop along the list. It
  also lets a full stack end the printing of a term: Elpi's printer catches every exception, and in
  JavaScript, where a full stack is one, the program went on with a text that was cut.
- **A run** has an instance of its own, so nothing of a run is left for the next. It runs `main`,
  if the text or a file of the page has one, as `elpi -test` does (or `elpi -exec main -- ARGS`, if
  `main` takes a list), then answers every query, a comment `% ?- goal.`, as the REPL does: a table
  with a column for each variable and one for the constraints left, or `true.` and `false.`; the
  first 100 answers, and a note if there may be more. The two are parts of one output: what `main`
  prints, and the answers. Elpi's warnings are shown with them, as the command prints them.
- **What a program cannot do here:** write a file or run a command, and a message says so. It reads
  the page's files. The builtins that make, rename or remove a file or a directory are as the
  backends have them: they work on files in memory in the JavaScript variant, and in WebAssembly the
  program gets an error in JavaScript's words.
- **Depth.** `std.rev`, `std.append`, `std.map`, printing and the rules of a constraint work on a
  list of 100 000 elements in the three browsers and both variants. A term nested deeply (`s (s …)`,
  or a list type of the program's own) still takes a call for each level, as does a list
  written out in the text; when the stack is full, a message says so. The lowest numbers that
  worked, all in Chromium: printing 400 levels, comparing 1500, a written list of 500 elements; in
  the JavaScript variant 100, 1000 and 250. The command goes past 200 000. More would take a
  printer, a unifier and a type checker that do without calls.
- **The editor** has elpi-lsp's syntax, type and determinacy errors, types on hover, definitions,
  other uses and colours. elpi-lsp has no completion: that is this package's, from the
  documentation of Elpi's builtins and the names of the text. A program that accumulates a file of
  the page has only its syntax checked before Run, and an information at that line says so. An
  error in a query is told on Run only: to elpi-lsp a query is a comment.
- **Left out.** Tracing, `elpi.toml`, plugins and Elpi's tests' own quotation. A float that is
  not a number prints as `nan`, where the command has `-nan` for some.

**Amended 2026-12-27.** Elpi 4.1.4. `std.findall` gives each solution variables of its own, and two kinds of
unification problem outside the pattern fragment are an error where they failed. Elpi's printer now lets
through the exceptions that its host declares critical, so `stack.patch` no longer changes the printer: it declares
a full stack critical in the web runner. That is `Stack_overflow`, or an error of JavaScript's own, because
js_of_ocaml tells a full stack by a regular expression, which may find no room either. The rest of the three
patches is still needed: Elpi has none of it. Nothing is held back.

**Both.** The runtime of a program compiled by js_of_ocaml or wasm_of_ocaml listens for the
worker's errors for ever, which keeps the program's memory. A worker that loads it again (a run of
Elpi, a prover whose stack was full) loads it through `languages/ocaml-script.ts`, which leaves the
listener out. `languages/text.ts` turns OCaml's places, in bytes, into the protocol's.

**Licences,** all of rule 7: Abella GPL-3.0-only (a bundled toolchain); Elpi LGPL-2.1-or-later;
OCaml's library, stdlib-shims and the two backends' runtimes LGPL-2.1-only, re LGPL-2.1-or-later and
menhirLib LGPL-2.0-only, each with OCaml's linking exception; yojson and atdgen BSD-3-Clause;
base64, lsp and uutf ISC; ppx_deriving, findlib, ppx_yojson_conv and Elpi's grammar MIT. Each text
is beside the module.

**Sizes and times.** Abella 0.19 MB to download, 1.8 MB on disk with both variants; Elpi 0.52 MB and
4.6 MB. On a machine with 16 cores that others used too (load 61 to 65 at full speed, 67 to 73 at
half a core), so upper bounds. Half a core is a CPU quota on the browser and the test's driver
together. In the WebAssembly variant:

| | Chromium | Firefox | WebKit |
|---|---|---|---|
| Abella: start | 0.2 s | 0.3 s | 0.3 s |
| Abella: first run | 0.1 s | 0.1 s | 0.1 s |
| Elpi: both workers start | 0.8 s | 1.0 s | 1.2 s |
| Elpi: first run | 0.1 s | 0.1 s | 0.1 s |
| Elpi: next run, with a new instance | 0.2 s | 0.4 s | 0.5 s |
| half a core: Abella: start | 0.4 s | 0.4 s | 0.7 s |
| half a core: Abella: first run | 0.2 s | 0.1 s | 0.2 s |
| half a core: Elpi: both workers start | 1.0 s | 1.5 s | 1.6 s |
| half a core: Elpi: next run | 0.6 s | 1.3 s | 1.0 s |

In the JavaScript variant a run of Elpi after the first takes 0.6 to 1.6 s, and 1.9 to 4.8 s at half a
core. `timeoutMs` is 20 s for Elpi and 60 s for Abella: the rest is for the program and the proof.

Checked by `<id>-conformance` and the specs in three browsers; `abella-native`
(every example of Abella's source, the goals of its proofs, files with a fault and the names it
makes up, against the command); `elpi-native` (the programs of Elpi's test suite, lists of 100 000
elements, queries, warnings and inputs, against the command and its REPL); `abella-steps` and
`elpi-behaviour` (documents at the same time, a stopped run, one without end, a full stack, files,
hidden lines, and for most sentences a run can end with, a program that makes it say so), each in
both variants.

### L58. Idris 2 on Chez Scheme (2026-12-22)

The Idris 2 package runs the compiler of Idris 2 0.8.0, the newest release, and idris2-lsp, its
language server, in the browser. Both are written in Idris 2, which compiles to Chez Scheme unless
told otherwise; so a page needs a Chez Scheme.

- **Chez Scheme in a page.** Chez's own portable machine, `tpb32l`: a bytecode, with its interpreter in
  C, which Emscripten compiles. Chez's own tool `pbchunk-convert-file` makes C of chosen bytecode, so
  WebAssembly. Release 10.4.1, one thread, no `eval`: the policy is `wasm`.
- **What is compiled.** The 98 modules of the compiler and the seven files of Chez's library that take
  a thousandth or more of the time of a check, and four files a program prints with (`hot.txt`):
  3,630 of the compiler's 7,478 functions, with those of its Chez backend. The rest stays bytecode, which is smaller. `pack.ss` takes the
  compiler apart for it: the functions of the chosen modules stay one form, so that they call each
  other directly.
- **Whose build.** nixpkgs' Idris 2, idris2-lsp and LSP-lib, none of them patched, with a main module
  of ours (`languages/idris2/server`): it answers one message at a time where idris2-lsp's reads
  standard input for ever.
- **A patch of Chez's kernel,** `kernel.patch`, 8 lines: Chez's compiler makes two shapes of calls to C that
  its interpreter has no case for, and a program that sorts or divides large numbers stopped there.
- **A flag of the linker,** `--table-base=4096`. Chez's collector marks an object it has moved with the
  number 0x3E in its first word. The first word of a code object can be the address of a C
  function, which in WebAssembly is a small number: function 62 was taken for the mark, and memory was
  lost. Now functions are numbered from 4096.
- **Libraries stay in memory.** Idris reads the libraries a module imports at every check; of the
  time of a second check that was nearly all. The server keeps the last four sets of imports as
  the compiler left them after reading, and starts each check from one. With and without this, 944
  modules of Idris's own tests gave the same errors, holes, colours and answers of the REPL, and
  153 programs the same Scheme. Three things differ: the numbers in names the compiler makes up
  (`{_:810}`), with the order that follows from them; a module with an error, of which this shows
  the names it could still read; and a missing import, which this marks at its place.
- **Two workers.** `lsp` for the editor; `run` for the outputs. A run is Scheme, as native: the second
  worker compiles the module, and the program runs in a worker of its own, in a new Chez
  Scheme that compiles it, and ends with the run or at Stop. So a loop, a crash or a full memory is
  the program's alone, each run has its own files, and playgrounds that share the package never mix.
- **A result is what native Idris gives,** since the backend is the same: `idris2-native` compares
  the 390 lines that four programs print, at each build. Exceptions: the system's name, `os`, is
  "unknown"; after `srand`, a random number from a range of 2^29 or more is another one, as Chez
  draws those differently on 32 bits; and the numbers of C's errors are Emscripten's, so `strerror 2` is
  "Permission denied" and not "No such file or directory".
- **An error stops the outputs, a missing case does not.** Native Idris runs a module after any
  error. Here a function without all its cases is marked, and the program still runs, as one is
  often asked for a hole before all cases are there; a call without a case ends the program. After any
  other error, such as a wrong type or a function that is not total, an output shows the errors alone.
- **Outputs.** `run`; `holes`, each hole's goal and context as the goals kind, each name in them
  with its detail through `inspect`, as Agda's (L21); `type` and `value` of a selection;
  `javascript`, what Idris's other backend makes of `main`, without that backend's own functions. A
  sentence beside it says how it can differ from the run. A module without `main` is checked, and its
  holes listed.
- **The editor** has case split, proof search, missing cases and a lemma from a hole as code
  actions: idris2-lsp's own.
- **Libraries of a site.** `libraries` are published packages: names of Idris's distribution, and
  packages built by nixpkgs' `buildIdris`. `sources` are the site's own modules, by the name a
  program imports. Their compiled form is `.ttc`, which only the same version of Idris reads; the site's
  nixpkgs gives it. What a library depends on, by its package file, comes with it from the
  distribution. The build stops at a library that depends on what is not there or has a C part, and at a
  module that is there twice. An example that imports from a library goes to the engines that have it.
- **Not in a page,** and said so when a program asks: threads, sockets, other programs, C
  functions beside Idris's own, and a C function that is given one of Idris to call. Input is given before the run; a program cannot ask for a line while it
  runs, since a page has no shared memory to wait on.
- **Size and time.** 10.8 MB as served. At half a core, in the three browsers, for a module of 27
  lines: 3.5 to 5 s until the workers are ready, then the first check 5 to 8 s, one after an edit
  1.1 to 1.6 s, a run 2.3 to 3.2 s. At a full core a module of 1,759 lines takes 14 s.
- **What a reader sees at the start.** On such a slow processor the first check is done 10 to 12 s
  after the press of Run, the program one to two seconds later; the download comes on top. In that
  time Run is disabled and, after half a second, a small ring turns beside it; its tooltip says
  "Downloading", "Starting" or "Running". No text on the page says how long it takes. The code can
  be read and edited, but has no errors, hover or completion yet: the first error in the editor
  comes after 5 to 7 s.
- **Stop ends a program, not a check.** The framework only asks the worker to cancel, and the
  compiler does not hear that while it works. A type that computes without end holds the outputs until
  the compiler's memory is full or the time limit of 60 s restarts the workers.
- **Limits.** A run and the compiler have 1 GB of memory each. Recursion has no other limit. A
  compiler whose memory is full says so and starts again.
- **Considered: Idris's JavaScript backend,** which made one script of the compiler, 4.8 MB as served. Five
  patches, 470 lines, brought the results of programs to those of the default backend and made loops of
  recursion that a worker's small stack could not hold. A module of 1,760 lines and a program that
  recurses 100,000 deep were still too much, and a full memory ended the page in Chromium. It was two to
  six times as fast in arithmetic.

### L59. Common Lisp on ECL, by its own Emscripten target (2026-12-22)

`common-lisp` (also `lisp`, `cl`, `ecl`) is Embeddable Common Lisp 26.5.5, its newest release:
the ANSI standard, with an interpreter and a compiler to bytecode in one WebAssembly module.

- **Whose build.** ECL's own configuration for `wasm32-unknown-emscripten`, as its `INSTALL`
  describes it: a native ECL of the same version (nixpkgs') compiles the Lisp parts to C, and
  Emscripten compiles that, GMP and the Boehm-Demers-Weiser collector, all three from ECL's release.
  Left out are ASDF, `defsystem`, sockets, threads and the compiler to C, which has no C compiler to
  call. Preferred to JSCL, a Lisp in JavaScript (GPL-3.0), which has a part of the standard.
- **What differs from that build** (`_common-lisp/ecl.nix`):

  | What | Why |
  |---|---|
  | `-O2`, where ECL has `-O0` | at `-O0` the Fibonacci number of 24 overflowed Chromium's stack |
  | WebAssembly's own exceptions for `longjmp` | not JavaScript's, which are slower |
  | Binaryen's passes before and after `--spill-pointers` | the collector finds a value only on the stack in memory. The pass puts there what is in a local, and `--flatten` first puts every value in one. Without it a collection at the wrong moment lost values. With it a test program prints the same with a collection at every allocation |
  | a stack of 16 MB, the program's data 512 MB at most | ECL then reports a full memory itself, as `storage-exhausted`, which a program can handle |
  | the collector's mark stack begins with 262,144 places, not 4,096 | thousands of objects on ECL's stack could fill it before it grew, and the collector then ended a right program |
  | three functions behind the linker's `--wrap` (`playground.c`) | the interpreter's call goes on in another of the browser's stacks ("Calls" below); the collector does not clear the stack by a recursion that is as deep; a program that sleeps shows first what it printed |

- **The patch** (`ecl.patch`, LGPL-2.1-or-later, applied with `-F0`):

  | Where | Why |
  |---|---|
  | `math_fenv.h`, `math_dispatch.h`, `number.d`, `num_co.d`, `parse_number.d`, ten files of `numbers/` | WebAssembly has neither traps nor flags for floats: `(/ 1.0 0.0)` gave an infinity in silence. The result of each operation is looked at, and the condition is the native one: `division-by-zero`, `floating-point-overflow` or `floating-point-invalid-operation` |
  | `numlib.lsp`: `atanh` | its pole, for the same reason |
  | `numlib.lsp`: the two `long-float` epsilons | a long float has 113 bits here, 64 natively on a PC |
  | `load.lsp.in` | leaves out the code walker (`walk.lsp`), under a notice of Xerox's that is no free licence. Nothing else uses it |

  `playground.c`, linked with ECL, is what the workers call, and the functions of the C library that
  Emscripten answers with nothing (`getrlimit`, `getrusage`). It hands a text over as characters:
  ECL's own `ext:octets-to-string` asks for all memory for more than 4,191 bytes, natively too.
- **Run** evaluates the program form by form, as `load` does. Printed text streams (`text/x-ansi`).
  The values of a form come as a listener prints them (`text/plain`), but for a definition's, and
  for a `nil` or an echo right after printed text. Of a list 200 elements are shown, then `...`; a
  value that holds itself is shown with labels, `#1=(1 . #1#)`. An error that nothing handles ends
  the run: its place, its type, the program's functions it came through, and a mark. Arithmetic
  errors say their operation (`DIVISION-BY-ZERO in (/ 1 0)`), for which ECL has no words. `break`
  and `*debugger-hook*` work, and there is no debugger to wait in; `step` evaluates its form. The
  output, the values and the marks are one output: only the run gives them.
- **Input.** A page's text goes in whole. Without one the program asks the reader for each line it
  reads, also by `read` and `y-or-n-p`; in a browser without stack switching the input is then empty.
- **Two more outputs, on demand:** the form at the cursor with its macro expanded, until it is one of
  Common Lisp's own, and the bytecode of the function at the cursor. They evaluate the definitions
  before that form, and nothing else; an error in one of those is told with its line.
- **Each program runs in an ECL of its own,** in a worker that ends with the run (as
  ClojureScript's, L41). So a run can redefine a standard function, a package or the reader, fill
  the memory or never end, and no other run notices. The next one's ECL is started once a run has
  ended.
- **The editor runs nothing of the document** but `defpackage`, without the two options that ECL
  evaluates (`:documentation`, `:lock`), and `in-package`: they say how the names after them are
  read; and the `require` of a library that the site itself gave. A scan with places finds what is
  not closed; then ECL reads each form and compiles it. Marked are the compiler's errors, functions
  and variables that nothing defines, and calls of the standard's functions with a wrong number of arguments (from the constants
  and the listing of the bytecode). Read but not compiled is a form that uses a macro of the
  document, or that names `macrolet`, `load-time-value` or `compiler-let`, as ECL itself reads the
  names: to compile these runs what they hold. One with `#.` or `#1=` is not read. After a form that
  may change the reader nothing is checked, and a hint says so. Hover and completion have ECL's own
  documentation strings, and for the 50 names most used of those without one a line written here;
  twelve functions have the standard's parameters, for which ECL's documentation has others.
  Definitions are those of the document.
- **Libraries of a site's own:** `sources = { mine = ./mine.lisp; }`. The package's ECL compiles
  each to its bytecode file when the package is built, and `(require "mine")` finds it, in the
  editor too. One that does not compile stops the build with its name and the reason. Published
  libraries need an order for their files, which ASDF gives natively (`asdf:concatenate-source-op`):
  not built.
- **As native ECL.** The ANSI test suite, 21 of its 24 chapters (not files, pathnames and system
  construction): 21,420 tests, of which none fails that passes natively, but for six in `numbers`
  that compare the last digit of `acos` or `cis` or the sign of a zero in `asinh` and `acosh`
  (musl's functions, not glibc's). Two programs of 313 lines, floats and their errors above all,
  print the same.
- **What differs:**
  - **Calls nest less deep.** A plain recursion reaches 10,900 calls in Chromium, 11,900 in Firefox
    and 12,300 in WebKit, natively 16,800; through `mapcar` 1,500 in each, natively 5,900. The run
    then ends, and the message names the depth, or the macro if one expands without end. One of
    Chromium's stacks holds about 1,150 plain calls, but only 240 of the heaviest, as those that
    print an object inside another. So after 200 the next goes on in a new stack, 50 at most:
    WebAssembly's stack switching, which a browser without it does not do (WebKit then reaches about
    2,500).
  - **A loop at the end of a stack** would switch at each call. So from the ninth call in a row that
    went on in another stack and needed no third, each gives the present one room for 25 more, up to
    500. It is 200 again after a call that did need a third, and at each form of the program:
    heavier calls may follow.
  - **Switching takes time.** 200 recursions of 1,000 calls take 0.1 s in Chromium, 0.2 to 0.3 s in
    WebKit and 0.4 to 0.7 s in Firefox (load 28). Twelve seconds of nothing else leave Firefox with
    memory. Playwright's own setting there records each switch, which takes longer and can use up
    the memory; the message then says so.
  - **A stack that a program can handle** (`storage-condition`) is only ECL's own, of 16 MB, which
    calls through its C functions fill first.
  - **Long floats** print 34 digits. Emscripten computes `exp`, `log`, `expt` and what is made of
    them as of double floats: 16 digits are right. A program that uses one is told so, once.
  - Fixnums have 30 bits. Above 536,870,911 an integer is no `fixnum`: `(check-type x fixnum)`, a
    slot of `:type fixnum` and an array of `:element-type 'fixnum` refuse it, and a method on
    `fixnum` is not chosen, where natively all of these work.
  - No files but in memory, no processes (`ext:system` gives -1, `ext:run-program` an error), no
    network.
- **Size and times.** 1.28 MB to download (the module 0.98, the documentation strings 0.19; a
  program alone 1.21), 5.6 MB on disk. Starting takes 0.4 to 0.6 s in the three browsers under a
  load of 28, a first run 10 to 50 ms, one right after another 0.1 to 0.2 s. These times are of
  Playwright's browsers, Firefox with `javascript.options.asyncstack` off, as a reader's is. With
  half a core, and that setting on, 1.4 to 2.8 s, 40 to 170 ms and 0.2 to 0.5 s. A run may take 20
  s, seven times the slowest start with its first run. At half a core a program that fills its
  memory one cons at a time meets that limit first.
- **Licences.** ECL and GMP are LGPL-2.1-or-later, some of ECL's files LGPL-2.0-or-later; the
  package has their source's address, the patch and `playground.c`, and says how to link it anew.
  The author allowed on 2026-12-22 `Boehm-GC` (the collector), the notices of MIT and Symbolics on
  `loop` (`LicenseRef-MIT-Symbolics-Loop`) and Boeing's on `defpackage`
  (`LicenseRef-Boeing-Defpackage`). The last asks that changes to its file be recorded, and the file
  is unchanged. `format` and the pretty printer are CMU Common Lisp's, in the public domain. Their
  notices are in `ecl.NOTICES.txt`. Linked from Emscripten are musl and its own runtime (MIT) and
  LLVM's compiler-rt, which computes long doubles (`Apache-2.0 WITH LLVM-exception`).

Checked by the unit tests (the reader with places, definitions), `common-lisp-conformance`,
`-behaviour`, `-input`, `-libraries`, `-native` and `-ansi` (about 80 s for the module's part), and
`tests/common-lisp.spec.ts` in three browsers, with an endless program beside another.

### L61. A site's own libraries, one shape (2026-12-22)

A site can add published libraries and code of its own to a language. Lua, Prolog, Go, JavaScript,
TypeScript, Rocq and Rocq on a remote take them so, and Fortran (L54); `docs/guide.md` has the table.

- **Two words.** `libraries` is a list of published packages, `sources` the site's own code by the
  name a program imports. OCaml, Haskell, Koka and Effekt had them. Python's
  `libraries` are Pyodide's own wheels, by the names in its lock file. Agda's `libraries` stays the
  choice of what comes of its standard library.
- **An entry of `libraries`** is what is most usual with Nix for the language: a name where nixpkgs
  has a set at the package's version (Lua, Rocq), else a package, or a source by its hash (Prolog's
  packs, Go's modules), else the language's own lock file (npm, by nixpkgs' `importNpmLock`).
  Nothing downloads outside a fixed hash.
- **One place for the rest.** `modules/languages/_libraries.nix` joins the entries with what they
  need, and refuses a name that is there twice; `languages/libraries-build.ts` stops the build with
  the library's name and the reason, prints each size, and writes `libraries.json`, the list of what
  is there; `languages/libraries.ts` reads it in a worker and has the sentence for a library that is not
  there; `modules/languages/_libraries-check.nix` is the check. A language adds one script, which
  says what a library must be and makes its files.
- **Made at build time by the package's own tool:** Lua's and SWI-Prolog's modules by the build the page
  runs, `.qlf` for the second; Go's archives and gopls's cache by the package's `go` and gopls;
  Rocq's `.vo` files by coq-lsp's own WebAssembly worker, as `.vo` files are read only by the build
  that wrote them; npm packages by Vite into ES modules, one copy of what two share, with the
  declarations TypeScript reads.
- **A library that nixpkgs does not have** can be given in every language: a package made as those
  of the set are, or its author's source. Of a source, what says which modules there are is what the
  language has for it: a rockspec, `pack.pl`, `_CoqProject` or a `dune` theory.
- **Licences are the site's to decide on.** The build refuses none. It prints each library's licence
  and size, lists the licence in `libraries.json`, and puts its text beside the files.
  `languages/licences.ts` takes the package's own word (nixpkgs' `meta.license`, `package.json`, a
  rockspec), else it knows the usual short texts; of a GPL's text it says none, as the text leaves
  open whether a later version may be taken. An npm library has the licences of every package that is
  bundled into it.
- **Everything loads with the engine.** Each library has files of its own, `libraries/<name>…`, and
  `_libraries.nix` alone says which files a worker takes. When the framework loads a file marked
  `lazy` on first use (its D69), the marks go there; the workers already read the list first. An npm
  package's file may hold a chunk another one needs, so its needs must then be in the list too.
- **Variants.** Each variant of a worker gets the same files (TypeScript's two, checked in both).
- **On a remote** the libraries are in the runtime and so in the jail's closure, and the page
  downloads none. The remote's Rocq is native, so a library may have an OCaml plugin.
- **MathComp stays on the remote.** MathComp 2 needs Hierarchy Builder, which needs Elpi's OCaml
  plugin, and the browser's Rocq loads only the plugins it was built with. The size does not decide.
- **Without the arguments** a package is one store path, the cached one, whoever builds it. Those of
  the seven languages moved once with this change, as their workers now read `libraries.json`, and
  ClojureScript's, as it runs programs with JavaScript's `module.ts`.
- **Not here.** Go to definition into a library: the framework's editor ignores a place outside the
  page's own code. npm packages from a CDN: the policy forbids it.
- **Left as they were:** OCaml, OxCaml, Haskell, Koka and Effekt, which have the two words already and
  their own ways to build. Of these only Haskell's errors list what is there (L118).

Sizes of the examples the checks build, on disk and to download (brotli):

| Library | On disk | To download |
|---|---|---|
| Lua: `inspect` 3.1.3 | 9.3 kB | 2.7 kB |
| Prolog: `list_util` 0.13.0 | 7.6 kB | 3.7 kB |
| Go: `rsc.io/quote` 1.5.2 with the two modules it needs | 1.5 MB | 288.1 kB |
| JavaScript, TypeScript: `preact` 10.29.8 with its hooks | 255.9 kB, most of it declarations | 26.2 kB |
| Rocq: `coq-record-update` 0.3.6 | 25.6 kB | 11.1 kB |

Their licences: MIT (`inspect`, `preact`, `coq-record-update`), Unlicense (`list_util`),
BSD-3-Clause (`rsc.io/quote`, `golang.org/x/text`, `ieee754`), ISC (`graceful-fs`, which must fail).

### L62. A site's own libraries: Scala, Gleam, Ruby, Scheme, SQL and Lean (2026-12-22)

Six more languages take `libraries` and `sources` in L61's shape; `docs/guide.md` has the table.

- **Scala** takes a library in the words of its build tools, `{ dep = "com.lihaoyi::fansi::0.5.1";
  hash; }`. Coursier fetches it from Maven Central with what it needs, in one derivation with a hash,
  as nixpkgs has no Scala libraries. Each jar becomes two files: its types (TASTy), which both
  workers' compilers read, and its Scala.js code, which only a run links. The site's own code goes in
  as text and is compiled with each program, because the page's compiler cannot write TASTy; the
  build compiles it once, to find its mistakes.
- **A Scala library's macros do not run,** so `derives` of circe or upickle, and sourcecode, do not
  work; cats, fansi and the parser combinators do. The compiler would first link itself anew with the
  macros (30 to 60 s). It then lacks parts of Java's reflection and of
  `java.nio.file`, and it cannot wait for a file of the class path inside a macro. A program that uses
  one gets an error that names it, and the build's log says which libraries define some.
- **Gleam** has its own lock file: a directory with a `gleam.toml` and a `manifest.toml`, as for npm.
  Each Hex package is fetched by the manifest's checksum, and compiled at build time by the package's
  own compiler. Each run gets fresh copies of the modules, so a counter in one starts anew; the
  standard library is loaded once. Of 20 packages tried, 16 build, lustre among them.
- **Ruby** takes the names of nixpkgs' `rubyPackages_4_1`, gems made as those are, and sources with a
  gemspec. The build writes signatures of a library from its source, from which TypeProf answers hover
  and completion. A gem with a C part is refused, as Ruby in a page loads no C.
- **Scheme** takes the names of nixpkgs' `akkuPackages`, the packages of Akku and Snow, where they
  have R7RS libraries. The build loads each library in the page's own Chibi, so one that needs a
  library Chibi lacks stops the build. Of 33 tried, about 20 build.
- **SQL has databases, no libraries.** SQLite has no packages, and an extension is C in its build. A
  source is a script, which the build runs with the package's own SQLite, or a database file.
  `ATTACH 'shop' AS shop` opens a copy of it in memory, as `ATTACH` opens a file elsewhere; the run may
  change it, and the next run has the first state again. The editor completes its tables, and the
  schema output has a tree for it. Attached by name rather than opened for every program, a site can
  have several, and a program says which one it reads.
- **Lean,** on a remote, takes the names of nixpkgs' `leanPackages`. A compiled module is read only by
  the version of Lean that wrote it, so the set is built with this package's Lean. nixpkgs has the
  revisions for its own Lean, 4.35: Cli, Qq and plausible compile with 4.37.1 too, Batteries does not. So
  `libraries` may also be a function of the set, which can change a revision. The packages stay in the
  store and in the jail's closure, and `LEAN_PATH` names them, so Lake's workspace stays empty (L23
  meant Lake to require them there). Mathlib was not tried: it is hours of building, which a site does
  itself.
- **Without the arguments** these six packages moved once, as their workers now read
  `libraries.json`.

Sizes of the examples the checks build, on disk and to download (brotli):

| Library | On disk | To download |
|---|---|---|
| Scala: `fansi` 0.5.1 with the one library it needs | 389.2 kB | 105.3 kB |
| Gleam: `gleam_json` 3.1.0 | 21.6 kB | 5.0 kB |
| Ruby: `rainbow` 3.1.1 | 27.2 kB | 5.7 kB |
| Scheme: `lassik-string-inflection` 0.2.0 | 4.1 kB | 0.8 kB |
| SQL: a script with one table | 24.6 kB | 0.2 kB |
| Lean: `Cli` 4.35.0 | 5.3 MB on the server | none |

For scale, not in a check: Scala's `cats-core` 2.13.0 with `cats-kernel` is 23 MB, 3.9 MB to
download; Gleam's lustre 5.8.0 is 979.9 kB, 162.6 kB to download; Lean's Batteries 4.37.0 is 126 MB on the
server.

Their licences: MIT (`fansi`, `sourcecode`, `rainbow`, `Cli`), Apache-2.0 (`gleam_json`), ISC
(`lassik-string-inflection`); of those that must fail, MIT (`redcarpet`) and Apache-2.0
(`simplifile`).

### L63. Haskell: Stop ends the program, not GHC (2026-12-22)

A page has one GHC for all its Haskell programs. Stopping a run broke it: a run beside the stopped one
ended with `schedule: re-entered unsafely`, and Run after Stop waited for ever.

- **The cause.** Once the host has cancelled a run, `emit` and `print` of the framework's worker
  library throw. The worker called `emit` inside the system call that writes the program's text
  (`fd_write`), so the exception unwound the runtime's scheduler (`rts_schedulerLoop`,
  `scheduleWaitThread`) from its middle. The runtime still counted as running Haskell, and the
  promise of the run was never settled. The next call into the runtime ended the instance; with no
  other run under way, the next one waited in the queue for that promise.
- **The mend.** Nothing in the worker throws into the runtime: what a stopped run still prints is
  dropped. The driver has one more entry, `stop`, which raises `UserInterrupt` in the run's thread,
  as Ctrl-C does in a native program: while GHC compiles, while the program computes, and in
  `threadDelay` or on an `MVar`. While the program is not over it gets the exception again, first
  after a tenth of a second. Haskell programs have no input here, so none waits for a line.
- **Not a new instance for each run:** starting one takes seconds. Not the runtime's own
  `promise.throwTo` either: it raises a `JSException`, which a program may take for an error of its
  own.
- **Threads take turns** at every heap block (`+RTS -C0`). One of them is the runtime's own, which
  goes back to JavaScript after 15 ms. Without the flag a program that computes lets no message in.
  Four programs took no longer with it than without.
- **Runs go one after the other** (`serve({ inTurn })`; the worker has a queue for what the editor asks
  beside them): one GHC session is not reentrant, and all programs have the same `stdin`, `stdout` and
  `stderr`. A run that is stopped before its turn
  does not begin. A library that was being loaded is waited for before the next call, as the linker
  counts it as loaded from the start.
- **A run is over when nothing of its program is left,** stopped or not. The threads of a native
  program end with its `main`; here they went on into the next run. The driver kills every
  thread that began in the run and holds the handles meanwhile, so nothing is printed after the
  end. Then the handles get back their buffering, encoding and buffers, and are open again if the
  program closed them. Without that, `interact` worked once and failed in every later run.
- **`bracket`, `finally` and finalizers of a stopped program run,** as after Ctrl-C, but nothing they
  print is shown. A cleanup that takes longer than a tenth of a second is interrupted as well.
  Finalizers of what a program left run after its end, unseen, for about a tenth of a second at most.
- **What still needs the host's restart** (the framework's D180): a loop that allocates nothing
  (`f x = f x`), a program that computes under `mask` or waits under `uninterruptibleMask`, and a
  splice of Template Haskell that does not end while the editor checks the code.
- **Two faults beside it.** Each check while typing ran the last program again, unseen: with
  `-fno-code` GHC still had its `main`. It only compiles now. And `stdout` was buffered in blocks,
  so a program that prints and then waits showed nothing until its end; now it is buffered in
  lines, as on a terminal.
- **Checked** by `checks.haskell-stop`: programs stopped while their libraries load, while GHC
  compiles, in `threadDelay`, on an `MVar`, while they compute or print, with a cleanup that waits
  and with a handler for every exception, alone and with another run beside them; then 200 runs, a
  third of them stopped, with level memory.
- **The other packages on GHC's WebAssembly backend,** Agda and Rzk, start a new instance for each
  request, so none of this concerns them.

Under Node.js, in milliseconds, twice each (Run after Stop: twelve times each):

| | Before | After |
|---|---|---|
| The first run, once GHC is up | 249, 236 | 248, 336 |
| A second run at once | 58, 54 | 68, 71 |
| Run after Stop | 5193 to 9651, with the host's restart | 69 to 126 |

A call that follows a run at once waits for its finalizers: a garbage collection, about 35 ms. The
driver grew from 39.7 kB to 57.9 kB (gzip).

**Amended 2026-12-24 (L72).** `inTurn` is gone: the worker gives `sideBySide: []`, with which every output
goes in turn.

### L64. The lock moves to framework 6f18ba4: runs beside each other, and programs that wait (2026-12-22)

- **Lock.** `paidia` moves to the framework's `6f18ba4`. The dependencies of its npm packages are the
  same, so the npm locks stay.
- **One queue, the framework's** (D184). `serve({ inTurn: ["run"] })` replaces `languages/in-turn.ts`
  in JavaScript, TypeScript, Gleam, Koka, Python and Haskell, and the queues of their own that R,
  Scala, C, C++ and LLVM IR had. A run that waits for another does not spend its own time on that, and
  one that is stopped meanwhile never begins. The compilers of Scala, C and Haskell keep a queue for
  what the editor asks, which is no output. The other queues stay (.NET, Dart, ClojureScript, Java,
  Fortran): they are for the compiler alone, and each program runs in a worker or an instance of its
  own.
- **Programs at the same time.** The kit now runs some and asks for everything else meanwhile (D183).
  That proves something only with a program that waits. An example with a line of input is one. Where
  there is none, the check names a program (`waits.text`): JavaScript, TypeScript, Python, Shell,
  Erlang, Elixir, Koka, Effekt, Haskell, SMT-LIB, Rzk and Lean. In the others not proved, a program
  cannot wait without holding the worker. No package mixed two runs up.
- **A program that waits, in Koka and Effekt,** ended at its first wait (`wait` of `std/async`,
  `sleep` of `io/time`), with status `ok`: `main` returns while a timer is set. The rest was lost, or
  printed into the next run of Koka. A run now lasts until the program's timers are over
  (`languages/timers.ts`), and an error after a wait fails it.
- **What is printed before a wait** came only after it in JavaScript, TypeScript and Python, which
  gathered prints on their own (left so in L60). They, Gleam, Koka, Effekt and Prolog now print
  through the framework's `print`.
- **A stopped program that prints again.** `print` throws once a run is stopped, which broke GHC
  (L63). A program that prints, waits or computes, and prints again was stopped in between, alone and
  beside another, in Go, Java, Dart, C#, Shell, Python, JavaScript, TypeScript, Koka, Effekt, Erlang,
  Elixir, Common Lisp, Idris 2 and the four assembly languages. The run beside it and the next one
  were right in all, with no restart.
- **Known faults of Scala's runner,** which is the compiler's own: what a `Future` or a timer prints
  after `main` has returned is lost, and a program whose `@main` method is called `run` does not
  compile. **Amended** by L83: that one compiles.
- **Run starts no language server** (D178), and a stopped worker has a second to answer, else the host
  restarts it (D180). No worker or spec here relied on the old ways, and one check did: SMT-LIB's
  stopped searches of a second. A program that prints without end may now end at the host's bound on
  lines, which the checks of ClojureScript and Common Lisp know. The host then restarts the worker, so
  a run beside such a program ends too. README and the site say when the server is downloaded.
- **Lean says that a check is over before the last list,** where an import fails. The editor was told
  that nothing is wrong, and heard the error right after. Where Lean has listed nothing, the adapter
  now waits for its answer to `textDocument/waitForDiagnostics`, which comes after the last list.

**Amended 2026-12-24 (L72).** `inTurn` is gone. Runs go one after the other unless `serve()` names their
output in `sideBySide`, as .NET, Dart, ClojureScript, Java and Fortran do.

### L65. The binary cache also holds what a package with libraries is built from (2026-12-22)

A site that gives a language `libraries` or `sources` builds that package itself (L61). It
also built the compilers for it, for up to an hour and three quarters (R). `cache-push` now pushes
these too (the author's choice of 2026-12-22, for 15 languages and what is small beside them).

- **Pushed:** the parts of Agda, Common Lisp, Dart, Effekt, Gleam, Idris 2, JavaScript, Koka, Lua, Nix,
  OCaml, Prolog, Python, R, Ruby, Scala, Scheme and SQL, with the workers' `node_modules`. They are
  103 paths, 345 MB compressed: R's 174 MB, Scala's 42 MB, `node_modules` 55 MB, all others
  74 MB. They spare some five hours of building. **Amended** by L95: Scala's are some 30 MB.
- **No list of paths.** `checks.cache-parts` finds them in the derivation files
  (`modules/dev/cache.nix`, `languages/cache-parts.ts`) and builds nothing. A language's checks name
  two packages or more, each with other libraries (`passthru.sites`). A derivation that only one of
  these has is the site's own. What a site's own derivations take, and is not itself the site's own,
  is a part. What a part was built from is none, as a site that downloads the part does not need it.
- **The packages of this flake are not enough of a rule:** R's libraries, its Fortran runtime and
  Emscripten's cache are built inside a module and have no name in the flake.
- **The check fails** when a language takes libraries and its checks name no such packages, and when a
  package of this flake is built for one of the sites alone: that is a part the other site should
  take too.
- **Not pushed,** as they are large for the time they spare. The list is `left` in
  `modules/dev/cache.nix`:

  | Language | Compressed | To build |
  |---|---|---|
  | OxCaml | 1386 MB | 60 minutes |
  | Haskell | 1182 MB | 5 minutes |
  | Lean | 815 MB | 32 minutes |
  | Go | 165 MB | 7 minutes |
  | Rocq on a remote | 95 MB | 1 minute |
  | Rocq | 40 MB | under a minute |
  | C#, F# | 31 MB each, 10 MB of it shared | under a minute |
  | TypeScript | 14 MB | under a minute |

- **Three references that cost much are gone.** Scala's packages took the whole compiler (59 MB) for one
  small file, now `packages.scala-memory-fs`. The licence texts of R's packages took the unpacked
  sources of R and LLVM (258 MB); R's own texts are now a derivation apart. And npm's note of what it
  installed, `node_modules/.package-lock.json`, named the archive of each package (55 MB); nothing
  reads it. All sizes are compressed. No compiler was built again for this.
- **`cache-push --list`** prints each path with its size and who takes it, and uploads nothing. A push
  first says how many paths it uploads and how large they are. Its check afterwards covers
  everything that a pushed path refers to.

**Amended 2026-12-27.** Lean is nixpkgs' own (L23) and comes from nixpkgs' cache, so building its parts takes under
a minute.

### L66. Python, OCaml and OxCaml keep a session (2026-12-23)

Playgrounds of a page that name one `session` are the cells of a notebook (the framework's D98, D176):
what one defines, the next one sees. The output `run` of these three packages now declares `session`.

- **Apart.** Two sessions never see each other's names, nor does a playground without one, which finds a
  new environment on every run, as before.
  - Python: each session has a module `__main__`, modules of the program's and the site's own,
    `sys.path`, a current directory with its files, and matplotlib's settings.
  - OCaml, OxCaml: the toplevel has one table of values by name. A run puts there what its session
    defined and takes it out at its end, with the types, the printers of `#install_printer`, the settings
    of directives and the names of weak type variables.
  - Not apart, with or without a session: what a program changes in the standard library itself (a Python
    function it replaces, OCaml's `Random` state), and Python's files outside the current directory.
  - **Amended 2026-12-27.** What a Python program sets up in `logging` (handlers, levels, formats, loggers,
    `disable`, names of levels, `captureWarnings`), the filters of `warnings` with a `showwarning` of its own, and
    `gc.callbacks` is apart now, and is exchanged with the rest. It is in the standard library too, but to set it up is
    the documented use, and the second Run of a textbook program printed each line twice. A library is
    loaded once, so what it sets up of these meanwhile is there for every program, as the library left it: also
    what it adds to a logger that the program had made before. What the program had set up in the same way before
    is not told apart, and stays the program's. A session that ran before another program loaded the library finds
    its loggers, but not the rest. A warning that Python shows once for each place is shown once in each run,
    and again after another program computed meanwhile. That takes 0.04 ms for each exchange, and 0.3 ms with matplotlib loaded.
- **What a cell shows.** In a session, Python shows the value of a cell's last line, as a notebook does,
  unless it ends with `;`, and the figures that are open at its end. **Amended** by L68: a value with the
  method `_repr_html_` is shown as the web page that it gives. Without a session it shows only
  what the program prints, as before. The OCaml toplevel answers in both.
- **Tasks of Python** go on between the cells, and print into the run of their session that is on. Without
  a session they end with the run. **Amended** by L73: they, and a program that waits, find what is
  theirs again also while another program runs.
- **What ends a session.** An error does not: what the cell did before it stays. Nor does a Stop that the
  program answers within the framework's second (D180): a Python cell that waits or prints, an OCaml
  phrase that ends by then. A longer computation, a time limit or a crash restarts the worker. All
  sessions in it are then gone, the chip says why, and the next run starts a new one.
- **The editor** is not told what the session has run. With `depends-on` it knows the cells that a
  playground names, and Run runs those first. Without it, a name of an earlier cell is marked as
  unknown, though the run finds it. So every cell of a notebook should name the one before.
  **Amended** by L69: since the framework's D201 the editor reads the earlier cells of the session
  without `depends-on`.
- **`check` keeps no session,** so a verdict is the same whatever ran before. An exercise that builds on
  other cells names them in `depends-on`.
- **`precompute`** runs a page's sessions in the same workers, so its results are those of Run.
  `checks.site` counts them on `/notebook/`, and the site's spec compares them with Run's. There an error
  ends the session (D176): the cells after it have no results.
- **Memory.** What a cell held is freed once it runs again: 200 runs of one that holds 4 or 8 MB leave
  the memory level. OxCaml's toplevel grows by itself, by up to 1 MB a run, as before. In a session, a
  module or a class that a cell of OCaml defines again stays in the toplevel's table, as in OCaml's own
  toplevel: other modules may refer to it.
- **Faults this ended, without a session too.** A printer or a setting that one OCaml program installed
  held for all later ones, and its modules stayed in memory (about 2 MB a run, for one with an array of
  300,000 numbers). Python's collector never ran between short programs, so cycles stayed (up to 2.7 MB a
  run); it now runs after each.

### L67. A page's tests in more languages (2026-12-23)

`check` answers the tests of an exercise (the framework's D193) in the languages below, besides OCaml,
OxCaml and Zig. `docs/guide.md` ("A page's tests") has the rules that hold in all of them.

| Language | How the author writes a test | What is not possible |
|---|---|---|
| ClojureScript (L92) | `cljs.test`: `deftest` with `is`, `are`, `testing`, `async` and `use-fixtures`, in the program's namespace or one that requires it | `test-ns-hook`; a place in the tests for a failure |
| ARM, x86-64, RISC-V, MIPS, LLVM IR (L92) | a line for each thing that the program leaves: `a0 = 9`, `table = 1, 2, 3`, `output = "9"`, `exit = 0` | input; the flags; the upper half of a vector register |
| Elixir | ExUnit: `test` and `describe` in a module with `use ExUnit.Case`, `setup`, `setup_all`, tags | doctests; tests side by side (`async` changes nothing) |
| Erlang (L92) | EUnit: `…_test()` and `…_test_()` with its macros, titles, fixtures and generators | meck and other libraries; `?capturedOutput` on AtomVM; a test that EUnit cancels has failed, none is skipped |
| Gleam | `pub fn …_test()` with `assert` or `let assert`, as `gleam test` runs it; the tests' file is `main_test.gleam` and imports `main` | gleeunit's own functions (`should`); a private function of the program |
| Go | `func TestX(t *testing.T)` of `testing`, with `t.Run`, `t.Error`, `t.Skip`; the tests' file is `main_test.go`, of the program's package | `TestMain`, examples, benchmarks and fuzz tests; an external package `main_test` |
| Haskell | a value `tests`: HUnit's `~:`, `~=?`, `~?=`, `~?`, `assertEqual`, `assertBool`, `TestCase`, `TestList`, `TestLabel` | HUnit's `Assertable`, `runTestTT` and other runners; Hspec and QuickCheck |
| Java | methods with `@Test`, `@DisplayName`, `@Disabled` and `@BeforeEach`, in a class or a compact file; the `Assertions` most used (`assertEquals`, `assertThrows`, …); `assert` | the rest of JUnit 5: parameterized and nested tests, `@AfterEach`, `assertAll`, timeouts; a class for the program in a compact file that has no class |
| JavaScript, TypeScript | `test`, `it` and `describe` of `node:test`, `skip`, `todo` and `only` of each; `node:assert` and `node:assert/strict`, also as `t.assert` | hooks (`beforeEach`), mocks, subtests (`t.test`), `t.plan`, each of which says so by name; the types in the tests are not checked, those of the program are (L79) |
| Nix (L92) | `lib.runTests`: a set of `{ expr, expected }` whose names begin with `test`, or are in its list `tests` | nix-unit's `expectedError` |
| Prolog | plunit: `test(Name, Options) :- Body` in a unit, with its options (`==`, `all`, `fail`, `throws`, `forall`, `setup`) and `assertion/1`; the import of plunit may be left out | the `timeout` option, tests side by side; a place in the code for an error |
| Python | `def test_…():` with `assert`; the methods of a `unittest.TestCase`, with fixtures and `subTest` | pytest; `IsolatedAsyncioTestCase` (an `async def test_…` works) |
| Ruby | Minitest: the methods `test_…` of a `Minitest::Test`, `describe` and `it`, `setup`, `skip` | RSpec; Minitest's plugins, benchmarks and parallel tests |
| Scheme | `(chibi test)`: `test`, `test-assert`, `test-not`, `test-error`, `test-values`, in a `test-group` or not | SRFI 64, whose failures lose the error's message; a place in the code for an error |
| Uiua (L92) | a line whose assertion `⍤` comes last, in a `test` block or not, as `uiua test` takes it; its comment is its name | what was expected: a failure gives the value beside the assertion |

- **What runs before the tests.** Python's top level does, as on import: `__name__` is `main`, so what
  stands under `if __name__ == "__main__":` does not run. Ruby's does, but for `if __FILE__ == $0`.
  JavaScript's does too; what it leaves waiting (a
  timeout) is not waited for. Go's variables and `init` functions do; its `main` does not and need not be
  there. Nor does Java's or Haskell's. Elixir's program runs whole, but for what it asks to run at its end
  (`System.at_exit`, so the tests of an `ExUnit.start()` of its own).
- **What the program prints in a check is not shown.** Run shows it, and a list of verdicts between a
  program's lines is hard to read. OCaml had it so; Zig shows what its tests print, as `zig test` does.
- **Each test is a step** (the framework's D57). The limit counts for one test, and the page says which one
  ran out of time.
- **Python's `assert` says what came.** Python alone says nothing of `assert total([1]) == 2`. The tests'
  assertions are rewritten as pytest does it: "expected 2, got 1", where the expected side is the one
  written out. `unittest` keeps its own words.
- **Ruby's Minitest** comes with Ruby and was in the package. Its messages are its own; the order is the
  file's. The report goes to a file that the worker reads as it is written. A test that ends Ruby (`exit!`,
  blocks nested too deeply) fails, and those after it run in a new instance.
- **Elixir's ExUnit** was in the package too. Its messages are its own, without the stack; a formatter of ours
  (`languages/elixir/beam/playground_ex_unit.ex`) writes them for the worker. `ExUnit.start()` is not needed. A test
  that stops the virtual machine (`System.halt`) has failed, and those after it do not run.
- **Prolog's plunit** is among SWI-Prolog's libraries. What it says of each test goes through a hook on its
  messages to a device of its own. The program's directives run before the tests; its queries (`?- Goal.`) and
  `initialization(main, main)` do not. An error while the program loads ends the check, with its place. A test
  that calls `halt` has failed, and those after it do not run.
- **Scheme's `(chibi test)`** is Chibi's own test library, and was in the package but for the colours it
  imports (`(chibi term ansi)`, now there). It takes the reporter as a parameter: the driver's writes each
  test's end to a device of its own. The program's forms run before the tests. An error between the tests of a
  group ends the group, and is a failed verdict in the group's name. A test that calls `exit` has failed; the
  others still run.
- **Gleam's `assert`** gives its operands to whoever catches it, so a failure reads "expected 6, got 5" with no
  library. gleeunit, which `gleam new` puts in a project, is not in the package: it finds the functions `…_test` and
  prints, and the worker does both. The tests are a module of the program's package, compiled with it once;
  `languages/gleam/compiler` takes them as a second text. Nothing of the program runs before them.
- **Go's own `testing`** runs the tests, and its report (`-test.v=test2json`) goes to a file that the worker
  reads as it is written; the program has its own standard output. A test with subtests has a verdict only
  if it fails itself. The tests are compiled and linked once. A panic, a deadlock or `os.Exit` ends the
  process, so that test fails and those after it run in a new process. `testing` has a pack of its own
  (0.5 MB, lazy), which was in the pack `net` (9.7 MB).
  **Amended 2026-12-26 (L82).** Examples and fuzz tests run too, and a skipped test has a verdict.
- **HUnit's names in Haskell.** GHC comes with no test library, and one more library would be in every
  reader's download. `languages/haskell/check/HUnit.hs` is 90 lines on `base`, compiled with the tests. The
  program and the tests are modules of their own: imports of one do not reach the other, and the tests see
  every name of the program, whatever its header exports. A test that waits for ever ends at its limit, as a
  run does.
- **JUnit's names in Java.** Its tests are what every course reads, and Java's own library has none. JUnit 5
  is under the EPL-2.0, which this repository takes for a whole toolchain only. `languages/java/junit` has
  four annotations and the assertions, written here under its names; nothing of JUnit is in it. A failure
  reads "expected 6, got 5". No other file can name a method of a compact source file (JEP 512), so there
  the tests join the document. The program is compiled and linked once with all its tests; one that ends the
  program (`System.exit`, a stack overflow) fails, and those after it run in a new instance.
- **Node.js's names in JavaScript.** Its test runner comes with the runtime that most people use, and no
  browser has it. `languages/javascript/check.ts` and `assert.ts` have the part of `node:test` and
  `node:assert` that an exercise needs; a unit test holds `assert` to Node.js's own. The program and its
  tests are one module, the tests in a block: they see what the program does not export, and it sees none of
  their names. An error's line comes from the source map of the transpiled program.
- **What it costs.** A package grows by 0.2 to 14 kB compressed, and a reader without tests loads nothing more.
  The program and its tests are compiled once. A check of the example's three tests takes as long as a run in
  Python, Elixir, Prolog and Gleam, and up to three times as long elsewhere: 2 ms (Gleam) to 0.5 s (Scheme).
- **Not there.** Rust has no Run: its compiler needs threads in a browser (the framework's D21). C, C++, C#, F#,
  Scala, PHP, Dart and R have no test runner of their own. Their tests are written with a library (doctest, xUnit,
  munit, PHPUnit, `package:test`, testthat), which would be one more thing to bundle, or with `assert`, which
  ends the program at the first failure.

**Amended 2026-12-24 (L72).** A failed comparison gives its two values as the verdict's `expected` and
`got`, and the page writes the words around them. The tests come to a run as `ctx.tests`.

**Amended 2026-12-26 (L83).** Java also has `@Nested`, `@BeforeAll`, `@AfterEach`, `@AfterAll`, `assertAll`,
`assertInstanceOf` and messages from a supplier. Parameterized tests and timeouts are still missing, and a test
that names a missing part of JUnit fails alone.

**Amended 2026-12-26 (L92).** A test that its author switched off has a verdict in every language, with the
reason: Ruby, Elixir, Prolog, Python, Java, JavaScript and Scheme left it out before. ClojureScript, Erlang,
Uiua, Nix, the assembly languages and LLVM IR have a page's tests, and Lean and Rocq a verdict for each theorem that
the page names.

### L68. HTML and CSS: the page beside the code (2026-12-23)

Two packages of one source, `languages/html/`. `html` is a page or a part of one, with the CSS in it;
`css` is rules for a page that is given. The page is drawn by the framework (`text/html`, its D202), so
animations, transitions and `:hover` work, and no script, link or form does.

- **The other half of a page is a file beside the code, under the name a page would use.** In `html`,
  `<link rel="stylesheet" href="style.css">` takes `style.css` from the files beside it. In `css`, the
  markup is the HTML file beside the rules: `index.html`, or else the first. The first `<link>` in it that
  names no file there is the reader's stylesheet; without one the rules go last in the head. SVG pictures
  are taken from the files in the same way (`<img src>`, `url()`). Without an HTML file the rules get a small page of
  the usual elements (`default-page.ts`). Hidden code before and after the reader's is part of the same
  text, as in every language. Why files: a course writes these names anyway, and the reader sees the
  file above the code; an attribute or a marker of our own would have to be learned.
- **Outputs, each its own.** `page` follows the typing. `tree` (HTML, on demand) is the tree a browser
  makes of the text, by parse5: what it added, moved, closed and ignored, each node with its place. With
  hidden code it shows the reader's part and what that stands in. A lone fragment is a page to both.
- **Two workers.** `page` draws and holds parse5; `lsp` holds the rest and comes when the reader turns to
  the editor.
- **Whose errors.**
  - parse5: the errors the HTML standard names, under those names, linked to the standard. The mark is on
    the tag or name that is wrong; the parser's own place is often behind it. An open `<title>`, `<style>`,
    `<textarea>` or `<script>` takes in the rest of the page: that is an error at its start tag.
  - html-validate, with rules chosen here (`says.ts`): what may stand where, stray and missing end tags,
    unknown and old elements, a picture without `alt`, a field without a label, a doubled `id`. parse5 says nothing of
    most of these. Its rules of style are off, and so is what a fragment breaks by being one. It stops at a
    tag that is not whole, so the text is then judged without that tag, and no other mark comes or goes while
    a reader types one. With an open comment or `<script>` it says nothing.
  - VS Code's CSS service, also in `<style>` and `style="…"`. It does not check values, so css-tree does
    (`color: rde`), and offers the nearest word that fits there. `ends.ts` marks the rule
    whose `}` is missing, and the `;` after a rule, for which browsers drop the next one (tried in three). The
    service takes the rules after a broken declaration for broken too, so each such declaration counts once
    and the rest is judged without it (`styles.ts`). css-tree is behind the browsers in places: a value with a
    function newer than its tables (relative colours, `calc-size()`, some shapes) is not reported.
  - Broken syntax is an error, the rest a warning. The sentences are ours, short, and say no more than the
    tool found. Once a page, a hint says that scripts do not run, and one that nothing is loaded.
- **The editor** is VS Code's two services: completion, hover, both tags of a pair renamed, definitions,
  folding, formatting, and fixes for misspelt names. Each side knows the other's file: classes of the
  stylesheet in `class="…"`, the markup's classes and ids in a rule. The `on…` attributes are not
  offered, as no script runs.
- **What is kept of the services' data.** Their `webCustomData.js` (from `@vscode/web-custom-data`) mixes
  sources. Kept are facts: names, the syntax of values, value names, status, the year since which browsers
  have it, and the address of the page on MDN; from mdn/data and mdn/browser-compat-data (CC0-1.0),
  web-features (Apache-2.0) and Microsoft's own lists (MIT). Left out are every description, as MDN's texts are CC BY-SA 2.5, and
  the ranking by Chrome Status (CC BY 2.5). The sentences on elements, attributes and common properties are
  this package's own (`words.ts`). The CSS service holds more sentences in its code (`builtinData.js`), of the
  CSS specifications for the most part: those become empty in the build. `checks.html-behaviour` looks for
  each description in the built workers and finds none.
- **No evaluated code.** html-validate checks its configuration with ajv, which writes a function and evaluates
  it. The configuration here is fixed, so a stand-in takes ajv's place (`ajv.ts`), and the policy is `plain`.
- **A page that another language prints.** PHP: where the text on stdout begins with `<!doctype html>` or
  `<html`, the run gives the page too, once, as its part `run.page`. Python: in a notebook, a value with
  `_repr_html_`, the method that notebooks ask, is shown as that page. Not Ruby: it has no such custom, and a
  script that prints HTML prints a text.
- **Not there.** Scripts, and so no JavaScript colours in `<script>`: its grammar is larger than HTML's and CSS's
  together. SCSS and Less, which the CSS service reads too: no browser does. No colour picker, no end tag typed by itself,
  no renaming of both tags as one types: the framework's editor asks for none of these.
- **Licences.** The two services, parse5, html-validate, css-tree and Shiki's grammars are MIT; what comes with them
  is BSD-2-Clause, BSD-3-Clause, ISC and CC0-1.0. `<id>.NOTICE.txt` holds each text.
- **Size.** To download, HTML 357 kB and CSS 199 kB (brotli); on disk 1.8 and 1.0 MB. Of these a reader who only
  looks takes 50 kB (`page.js`, parse5 nearly all of it) and the grammar (21 and 11 kB). The editor's part is
  286 and 137 kB; measured each by itself: the HTML service 49 kB (89 with the descriptions), the CSS service 86 (128),
  html-validate 122 with ajv, css-tree 50, parse5 36.
- **Times**, on a machine with a load of 3 to 4 on 16 cores, three pages each, the first of them with an empty cache:

  | | From Run to the drawn page, HTML | The same, CSS after it | From a key to its mark, server running | From a key to the changed page |
  |---|---|---|---|---|
  | Chromium | 0.2 to 0.4 s | 0.13 to 0.14 s | 0.18 to 0.19 s | 0.52 to 0.55 s |
  | Firefox | 0.35 to 0.65 s | 0.28 to 0.29 s | 0.19 to 0.20 s | 0.52 to 0.54 s |
  | WebKit | 0.31 to 0.62 s | 0.16 to 0.25 s | 0.18 to 0.19 s | 0.52 to 0.53 s |
  | Chromium, half a core | 1.2 to 1.5 s | 0.4 to 0.5 s | 0.10 to 0.18 s | 0.5 to 0.8 s |
  | Firefox, half a core | 1.4 to 2.4 s | 0.6 to 0.7 s | 0.10 to 0.28 s | 0.5 to 0.9 s |
  | WebKit, half a core | 2.3 to 4.4 s | 0.8 to 1.1 s | 0.10 to 0.39 s | 0.6 to 1.1 s |

  Half a second of the last column is the pause that the framework waits for. A page of 12,000 characters takes the worker
  8 ms, its tree and its problems about 30 ms each; while a tag is typed, the problems up to twice that. `timeoutMs` is 10 s. 200 texts in a row leave the memory of either
  worker level.

### L69. The lock moves to framework 1ccdfbb: the page's tests, lazy files and a library's text (2026-12-23)

- **Lock.** `paidia` moves to the framework's `1ccdfbb`. The dependencies of its npm packages are the same,
  so the npm locks stay. Of its renames only the harness page's `<paidia-items>` (now `<paidia-output>`)
  was used here.
- **The page's tests** (D193). `check` of OCaml and OxCaml says `tests: true` and runs with Run (it was on
  demand); each has an example, "Tests", with a file of tests beside the code and the verdicts its `check`
  gives. Zig's `check` says it too: its tests are `test` blocks in the code. Not so in egglog and ARM64
  (the verdicts of the program's own checks are in Run), Lean and Rocq (their tests are appended
  to the document and give no verdict output), nor in the type checks of Agda, Twelf and Rzk.
- **A later cell knows the earlier ones** (D201). Python's, OCaml's, OxCaml's, JavaScript's and
  TypeScript's workers already read the document the context gives. The notebook spec has a fourth cell of
  the session with no `depends-on`; typing an unknown name there marks that name alone.
- **Lazy files** (D189), what a first run does not download now: Go's packs `text`, `net` and `rest`
  (22.0 MB), Agda's standard library (16.2 MB, fetched when a text imports a module that is not built in;
  comments are left out), Scala's compiler IR (20.4 MB), and with a site's packages each of Python's
  wheels and R's packages with its help. C++ (22.6 MB) and LLVM IR (0.5 MB) had marks. The kit's figures
  of the start and the lazy files: Go 31.4 MB and 22.0 MB, Agda 6.5 and 16.2, Scala 20.3 and 20.4, C++
  21.9 and 22.6 (15.6 for the variant without the modules), LLVM IR 14.8 and 0.5. **Amended** by L95:
  Scala 18.4 and 15.4. A pack or the library
  that did not come is asked for again by the next run (`languages/go/packs.ts`; `languages/agda/load.ts`),
  and unit tests hold it; the framework's page answers a later ask of a failed file afresh. Not proved: a
  program that needs Scala's IR (a library's macro does not run here), and Pyodide's second try at a wheel.
- **Small ones.** Python offers the import a name needs with its completion (ty's own edit, in 1-based
  places; the Python spec takes one). `print` and `emit` answer `false` after a Stop, so Python, Erlang, Dart and ClojureScript lost
  their own checks of the signal; JavaScript's console and Java's run throw on `false`, so a program that
  prints in a loop ends at its next line. Scala's and Dart's variants name the probe `js-string`. Idris 2
  names the file after the module in each of its workers already.
- **A definition in the standard library** (D187): Go's (gopls's sources) and Dart's (the SDK) give the
  panel below the code its text (unit tests; no browser spec has clicked one yet); `languages/library-text.ts` gives the address `playground://outside/<path>` and
  answers `workspace/textDocumentContent`. Left out, as more than a small function: C and C++ (clangd's
  headers are in the worker's files, but its adapter queues every message and the headers' root is not
  settled), TypeScript (its libraries are inside `tsc.wasm`, not the worker's to read), Gleam and Zig (the
  servers' files are not the adapters'), Koka, Lean and Rocq (their servers' sources are not in the page).
- **The demo site.** The framework runs every playground when it finishes the pages and stops at one that
  ends in an error (D195); each language page's examples whose status is `error` say `data-build="fails"`.
  `checks.site` passes.
- **Amended 2026-12-23.** The lock moves on to the framework's `bc51e43`: a web page (`text/html`) is drawn
  whole, changes in place and follows the site's colours (D202); a page shows the titles of a package's
  `l10n` file (D205), and code fixed around the reader's (D197). Its npm packages have the same
  dependencies, so the npm locks stay. No package gave a page before L68 or has an `l10n` file, so nothing
  else changes.

### L70. The titles of tabs, options and groups in 27 languages (2026-12-23)

A page shows a package's titles in the page's language where the package has them (the framework's
D205). No package had any: a German page said "Ausführen" on the button and "Output" on the tab.

- **One table**, `languages/titles.json`: 91 English titles, each with a note that says what a reader
  sees under it, and its word in each of the framework's 27 languages besides English. Several packages
  share a title (55 have "Output"); in a file per package its word would stand in as many places and
  could differ. Ten more titles are names (`JSON`, `LLVM IR`) and the same in every language. A second
  agent checked each word by its note.
- **The build makes the files.** `cp.mkLanguage` here (`modules/languages/_titles.nix`) writes
  `l10n/<tag>.json` from the manifest's own titles, so no package's module says anything. A word that is
  the English one is left out, and a language with no other word gets no file.
- **What is translated:** the titles of outputs, options, their values, parameters, parts and groups. The words of
  the framework's Check button and of its list of problems are the base of "Check" and "Problems". The name of a compiler's pass (`mem2reg`) and a flag (`-O2`) stay.
- **One word for one thing.** The output `optimisation` of clingo and MiniZinc is now `optimization`,
  "Optimization", as the option of the compilers is spelled. Both share an entry; its note names both
  uses.
- **What is not:** the names of examples (234 of them, about 6,300 texts; the code and comments they
  open are English too), and a package's name and description. A name in the file would also take the
  place of the name that a site gives its own engine of a language.
- **Checks.** `checks.titles` compares the table with every package's titles, by evaluation alone: a
  title without an entry is shown in English and fails the check, and so does an entry that no package
  uses. A unit test (`languages/titles.test.ts`) holds each entry to every language that the framework
  ships. The kit checks each file against its manifest, and Lua's spec opens a playground on a German
  page.
- **Sizes** (brotli). A page fetches one file for each package it shows: 84 bytes in the median, 44 for
  Lua in German; the largest is LLVM IR's, whose passes are values of an option (818 bytes in Greek and
  Thai, 669 in German; next is C's, at most 236). An English page fetches none. The manifest names each
  file with its hash, which adds 1.0 kB to it on every page (Lua's: 1.1 to 2.0 kB).

### L71. The lock moves to framework 372def6: completions with places, files with the document (2026-12-23)

- **Lock.** `paidia` moves to the framework's `372def6`. The dependencies of its npm packages are the same,
  so the npm locks stay.
- **What a completion puts in** (D207). The framework's editor takes snippets now: it puts the cursor at the
  first place, and Tab leads to the next. A package takes what its server sends of itself to an editor that
  takes them, mended where it is wrong. What a server ships turned off stays off, and no snippet is ours.

  | Language | What goes in |
  |---|---|
  | Dart, Zig | a call with a place for each argument, whole overriding methods (Dart), templates of statements |
  | Koka | the same and templates of handlers; a patch takes away the places of implicit and optional arguments (`println(x,)`) and sets a handler's clauses in by one step |
  | Go | a call with the cursor between its brackets, `Field: ` in a struct, templates behind a value (`xs.for!`) |
  | C, C++ | a call with the cursor between its brackets, and the signature beside it; templates of statements, whose body the adapter sets in. Not a place for each argument, clangd's other way: those of a variadic function (`std::println`) would have to be deleted |
  | Rust | newly on: a call with a place for each argument, templates of statements and behind a value; the likeliest first |
  | TypeScript | newly on: all of a method that a class or an object lacks, a `case` for each value left. A function comes without brackets, TypeScript's default |
  | JavaScript | newly on: a `case` for each value left, `this.` and `["a-b"]` where they are needed |
  | HTML, CSS | newly on: `class="…"`, `rotate(…)`, `rgb(…)` with a place for each value. The end tag comes when asked for. A place never holds the example that is in a value's name (`rotateX('angle')`) |
  | Typst | newly on: Typst's templates, whose places (`${name}`) are not written as LSP has them, so the worker does |
  | Python | names; `sep=` and `collections.OrderedDict` whole. ty's brackets behind a function are off as it ships, and wrong where the function is a value (`key=len`) |
  | C# | names: Roslyn's snippets are for keywords only and need parts of an editor that the package leaves out |
  | The others | names: their servers have no snippets (F#, Haskell, OCaml, Ruby, Nix, Gleam, Rzk, Rocq, Lean), or the package offers names of its own |

- **Files with the document** (D179). HTML, Zig, R, Nix, Shell, Elpi and Abella name `documentContext`, no
  longer `files`: the host sends the files before the text, so Abella's editor finds them before the first
  Run. Each has an example with files. Elpi's language server still takes none: a program that accumulates
  a file is checked for its syntax until it runs.
- **A text that a language does not come out of** (D208) is kept from its worker until it changes. For that
  the framework has to know which text is checked and which run has begun. Every package was asked with a
  clean text, a broken one and a run, but for the two on a remote, whose code was read. Dart's server leaves out the version of a document, which the worker
  adds; Koka's said nothing of a clean text, which a patch mends; Typst, Lean and Rocq now say
  that a run begins. Rocq says so once coq-lsp is at the text, as it checks one document after the other.
- **Notices.** What Lean's and `rocq-server`'s jails hold was compared with the licence texts beside their
  workers: Node there is `nodejs-slim`, without npm and Corepack. Lean's names Bash because
  the jail holds it: the C compiler that `lake` names starts through a script.

**Amended 2026-12-24 (L72).** No worker names `documentContext`: each is told the files with the document.

**Amended 2026-12-26.** HTML, CSS, Zig, R, Nix, Shell, Elpi, Abella and Typst say `readsFiles: true` in
their manifests (the framework's D237). The kit runs the example with files of each. In the editor:

- HTML, Zig, Abella and Typst: code that needs a missing file has an error, which the kit proves.
- R and Shell: the functions of a file that the text runs by `source()` are known, and ShellCheck follows a
  script into the files that it sources. Without the file there is a warning, which the kit does not count:
  `r-behaviour` and `shell-behaviour` prove it, and the kit prints "not proved".
- CSS, Nix and Elpi: the servers read no file. Those of CSS and Nix say nothing of one; Elpi's says that it is
  read when the program runs, and checks the syntax until then. They keep the word: their runs read the
  files, the editor marks no code as wrong for using one, and without the word the page would tell the
  site's author that the language works on one file.

### L72. The lock moves to framework 848c563: the wire of 1.0 (2026-12-24)

- **Lock.** `paidia` moves to the framework's `848c563`. Its `docs/migrating.md` lists every name that
  changed; here is what a language does with it.
- **Which runs go in turn** is `sideBySide` of `serve()`. A language names there the outputs whose runs
  share nothing: a worker, an instance or a simulator for each run. Their runs start at once, so a
  program that waits for input holds up no other playground of the page, and the outputs it does not
  name go in turn. A language that leaves the list out has one interpreter for all runs: Run and the
  buttons of an item go in turn, and only what an edit or the page asks for (`change`, `demand`)
  starts at once. C, C++ and Haskell give the empty list, which puts every output in turn, since each
  of theirs needs the one compiler. LLVM IR names the interpreter and the graph alone.
- **Fortran and Zig ask for a line on a page too.** Their programs wait by JSPI, and their manifests
  named no `input`, so only a check's own client was ever asked. The first variant of their `run`
  worker now declares it, with the probe `jspi`; the second is the same worker for a browser without,
  and there the page says that the input must be typed before Run, or, where it shows no input field,
  that the program runs without input. `tests/side-by-side.spec.ts` has each language that asks.
- **The document is the framework's.** A run takes `ctx.document`, which is the text to run, with the files
  beside it and the line where the reader's code starts; the page's tests are `ctx.tests`. No worker
  reads the text that its language server keeps, since a run may bring another. Typst, Lean and Rocq, which
  speak the protocol themselves, do the same. OCaml and OxCaml do not answer for the page's
  hidden definitions, as Python, R and Twelf do not; an error in them is still shown.
- **A native language server** hears nothing of the framework: `languages/native-server.ts` keeps every
  `playground/` message from it (C, C++, Dart, Gleam, Go, TypeScript, Zig).
- **One `expected` for an example**: what Run prints, in the order of the outputs, or a file for each output.
  `paidia check <package> --update` writes them, and they show tables, trees and problems too.
- **Verdicts** have `expected` and `got` where the test compares two values, as the language writes them:
  Gleam, Haskell, Java, JavaScript, OCaml, OxCaml, Python, Scheme and TypeScript. `message` is what the test's author
  or the runtime says. ExUnit's, Minitest's and `std.testing`'s own words stay as they are.
- **A site's own libraries** are `libraries` and `sources` in every language. Haskell's and Python's
  `packages` and Koka's and Effekt's `modules` are gone.
- **Places** come from `positionAt` and `offsetAt` of `@paidia/protocol`, not from a table of lines in each
  language, and a capability that a handler implies is not said again.
- **Remotes.** The checks start `paidia-remote`, which the framework builds for Linux alone: elsewhere they
  are not there, and the browser tests skip Lean and `rocq-server`. `rocq-server` may compute 130 s without a word
  (`busySeconds`), and Lean may have 330 processes and threads (L23).

**Amended 2026-12-26 (L90).** C, C++ and LLVM IR name every output now: what needs the one compiler takes its
turn at it, and a program that waits for a line no longer holds up the others.

### L73. Python asks for input, and its grammar is compiled (2026-12-25)

- **`input()` waits for the reader.** Pyodide's `run_sync` suspends a program (JSPI), and it works in every
  program that this package runs, since Pyodide's event loop starts each step of a task by a promising
  call. `sys.stdin` asks for a line through `ctx.input()` when the program reads one. As under L72, the
  `run` worker has two variants of the same files, the first with the probe `jspi` and the feature
  `input`. Where a page gave input, that is read and nobody is asked.
- **Without JSPI** a program is at the end of its input, as before. The page says that this variant
  runs without input, from the features that the variants declare; `lacks` would say it a second time.
  A program that fails after it read input that nobody gave says so below its traceback, and where to
  type it if the page has a field for it.
- **While a program waits for a line it does nothing else,** as at a terminal: the steps of its other
  tasks are held until the line comes, and so is a task that wakes from `time.sleep` meanwhile. A callback
  that the program cancels once it has its line does not run, though its time came while it waited: so
  an `asyncio.timeout` around `input()` does not fire late.
- **Programs run beside each other** (`sideBySide: ["run", "check"]`), or one that waits would hold up
  every other playground of the page. There is one interpreter, so before a program computes, `runner.py`
  puts in what it finds there: its modules, its directory, `sys.path`, the streams and the
  arguments, matplotlib's settings and its open figures. It is the same exchange that keeps sessions
  apart (L66), done whenever another program's turn comes and not only between two runs.
  - A turn begins in two places, and both make the exchange: a step of the event loop, and the return
    of `run_sync`. All that suspends a program in the middle of a step goes through it: `input()`,
    `time.sleep`, `asyncio.run` and `run_until_complete` inside a function, and a program's own call. So
    `runner.py` puts its own `run_sync` in the place of Pyodide's. It waits for the end of what it is
    given, and raises its error in the program: Pyodide's prints the traceback of each such error, also
    of one that the program handles, of the cancelling of a task that sleeps when its program ends, and
    of a line that Stop refuses, this one in the output of the program that computes then.
  - Stop ends a program in each of these: it cancels what the program waits for, as it does at an `await`,
    and what the tasks of the run are suspended in, which would not hear of it from a program that awaits
    them. A cell that awaits a task of an earlier cell which sleeps is not ended so: the worker restarts.
    A program's own `cancel` reaches a task that is suspended so at its next `await`, as in Pyodide.
  - `sys.exit()` and a `KeyboardInterrupt` in a task end the program where it awaits the task. Pyodide would
    end the interpreter, and with it every program of the page (in Chromium the page itself). Where nobody
    awaits the task it is an error like any other, and the program goes on; CPython ends the program.
  - A program's files are moved to a place of their own under `/home/sessions` when another's turn comes,
    a new one each time, and back for its own. So what a program leaves in its directory fails no other:
    a directory without permissions or a link is moved like any other, and removed with the program.
  - An exchange that fails, say since a program made `/home` read-only, ends the program whose things
    could not be moved, with that error. The step of no other is lost.
  - A task that outlives its forgotten session computes in a directory of its own, which is removed after
    each turn, and its output is dropped. A program that has ended is not put in again: what the event
    loop still does for its task is no step of it. What the collector frees after a program ended, and
    what that begins (the `finally` of an unfinished asynchronous generator, a `__del__`), runs in an
    environment of no program, which keeps no file and shows nothing.
    **Amended 2026-12-26 (L84).** A `__del__` of what a program without a session leaves runs at its end, and is shown.
  - What is written past `sys.stdout` (`os.write(1, …)`, C code) is shown with the program that computes,
    also a character that is written in parts.
  - Not apart: what a program changes in the standard library itself, but for what L66 names; files outside its
    directory, such as those in `/tmp`; and a Python function that JavaScript calls by itself
    (`js.setTimeout`), which belongs to no task and runs among the things of the program that computed last,
    its output too, as does a task that is begun in an empty `contextvars.Context`. A program can also end or break the others: a loop without end restarts the
    worker of all, and one can remove the directories of the others, or take the permissions from `/home`,
    where they all lie. The playgrounds of a page that share a
    worker are one author's (the framework's D109); a stranger's code has a worker of its own.
  - The runs of one session go one after the other. The time that a cell waits for the one before it does not count
    against its limit.
- **Compiled grammars.** Python's, JavaScript's and TypeScript's had five patterns that the framework
  cannot keep as data (its D121), and a page loaded the translator for them. `languages/grammar-rules.ts` puts
  other rules in their place, which `languages/python/grammar-rules.ts` and
  `languages/javascript/grammar-rules.ts` hold: possessive spaces as a lookahead, an atomic group as a
  lookahead with a reference, `\G` in an alternative as two rules. Oniguruma, for which the grammars were
  written, gives the same scopes with and without the changes: 118,000 lines of the three languages were
  compared, also cut and shuffled. `checks.compiled-grammars` fails if one is not compiled again.
  - One colour on a page is new, and right: a string on the line after a `\` is a string, not a
    docstring. The translated pattern had ended the rule a line early.
  - Nine of Python's rules for strings in three quotes end with a reference alone, such as `(\2)`,
    here with `(\2)()`: the framework's compiled form finds such an end by the text around the
    reference, and took any pattern between brackets for it.
- **Not compiled:** Haskell, C#, Elpi (patterns that call themselves), Koka (a pattern that Oniguruma refuses
  too). Nor are C, C++, Common Lisp, CSS, Elixir, Erlang, Fortran, Go, HTML, Java, PHP, Ruby, Scala, Shell
  and Typst: the build's log names the first pattern of each that needs the translator. Whether a few
  changes would do there is not tried.

### L74. Each language as an npm package (2026-12-25)

For a site with a web server and Node.js, and no Nix. The framework's D88 and D104 have the form of such a
package and how a page takes it from a CDN; here is what a language's own adds.

- **What.** `@paidia/lang-<id>` for each language with a browser build, 65 of them (`packages.npm-<id>`,
  `modules/dev/npm.nix`), by the framework's `lib.mkLanguageNpm`. `rocq-server` and `lean` run on a remote
  and have none. No dependency and no script. `@paidia/core` is an optional peer: npm installs none for it,
  as a page may have the framework from a CDN, and refuses to install a language beside a version outside
  the range. When a site that has both moves `@paidia/core` alone, npm only warns (`docs/npm.md` has the
  table), so each README says to move both in one command.
- **The version is the package's own**, from 1.0.0. A toolchain's own is often no version for npm ("LLVM
  23.1.8, ASim 2026-06-10"), leaves no number for a mend here, and says nothing of what a page may name. A
  site cares for three things. Major: a name that a page can write is gone, or the package needs the
  framework's next major version. Minor: another toolchain, whose messages and results may differ, one
  more name, or a newer minor version of the framework. Patch: the rest. `~1.2.0` then keeps a toolchain,
  and `^1.2.0` a page's words.
- **A patch installs wherever the version before it did.** The peer's range starts at the minor version of
  the framework that the package was built with, `^1.4.0` for 1.4.2: a patch of the framework adds nothing
  that a package could need. A package that needs a newer minor version moves by a minor step at least.
  With the floor at the exact version and a patch for it, a site on `~1.0.0` of both could no longer
  install once such a patch was out: npm does not go back to the version before (`ERESOLVE`).
- **When it moves.** When the package's own files change, by the hash in `cdn/packages/<id>.<hash>/`, or
  when it needs the framework's next major version. The frame documents beside them are the framework's, and
  `paidia site` writes a site's own: a change to them alone moves nothing. A page that takes the package
  from a CDN has the frames of the package, so a security fix in them is a release of all packages, named by
  hand.
- **`npm/releases.json`** says what was published. `npm-release` compares the packages with it and writes
  the next versions (`npm/release.ts`). A release is a tag `npm-<date>`: many versions go out under one, and
  a tag for each package would be 65. `biome.json` keeps the form that `npm-release` writes, a line for each name, so
  that a release changes only the lines of its packages. The workflow follows the framework's (its D102): staged with npm's
  trusted publishing, approved by the maintainer. It refuses a package whose files differ from its row: Go's
  cache, Haskell's packages and Effekt's compiler differ in each build, so the workflow has to take the
  build that was tested, from the binary cache.
- **Before approving**, `npm-staged` downloads each staged archive and compares it with the one built on the
  maintainer's computer; it also names a staged version that the tag does not publish, and compares the draft
  of the release on GitHub (amended below). npm shows a SHA-1 for a staged version, and nobody compares 65
  by eye. With 65 names one may be refused, so a run after one that failed stages what is missing, and
  leaves alone what is published with the same archive; `npm-staged` takes that for right too.
- **Sizes.** jsDelivr's limit of 150 MiB is on a package's files unpacked, measured on 2026-12-25: it serves
  one of 154.7 million bytes unpacked, and answers 403 to one of 159.2 whose archive is 80.8, and to one of
  246 whose archive is 23.7. Go is the nearest to it, at 149 MB (161 MB until its release, over the limit).
  The README of a package over it says that a site serves it itself; no language is cut for a CDN. C++ is next,
  at 122 MB. `npm/sizes.json` holds every size.
- **Licences.** An npm package is passed on by whoever serves it, so all it must say is in it. The check
  found what was missing, and the language packages have it now, for every site. OCaml, OxCaml, Effekt,
  Koka, Agda and Haskell lacked the texts of libraries that their compilers link: Koka's `license` named
  neither GMP (LGPL-3.0-or-later) nor co-log-core (MPL-2.0). 26 packages under the GPL, LGPL, MPL, EPL or
  EUPL had no `<name>.SOURCE.txt`, which says where the source is, as MiniZinc's and Forth's had
  (`modules/languages/_source.nix`). GPL-3.0, section 6 d, takes an address of another's server for it.
- **Checked** (`checks.npm`). npm alone, without a network, installs all archives into an empty project.
  Lua's README is then followed as it stands, command and page, with every language named in the command,
  to a program that runs in Chromium. Each address of a source is one that a browser opens.

**Amended 2026-12-26: a draft, compared before it is public.** As the framework's D102 of that day. The
workflow's last job published the release on GitHub as soon as the packages were staged, so its `SHA512SUMS`
was public before anybody had compared a byte. It makes a draft now: it deletes one that an earlier run left,
and leaves a published release alone. `npm-staged` compares the draft too: its whole text, its `SHA512SUMS`,
and that it holds no other file. A missing draft is an error. It also holds each staged version to the
dist-tag `latest`, which npm applies at the approval. The maintainer publishes the draft last. The workflow
rests on three settings outside the repository; the fourth, the comparison, is a step of the release.
`docs/npm.md` has the steps. The framework puts a link in place of a text that is longer than the 125,000
characters GitHub takes; that of all 65 languages here has about 7,000 (measured), so it needs no such way out.

**Amended 2026-12-26: what is true only before the first release** stands in README, `AGENTS.md` and `docs/`
between `<!-- unpublished -->` and `<!-- /unpublished -->`, as in the framework's documents. `npm-release` takes such
sentences out with their markers when it writes the rows of a release, and `checks.unit` fails while
`npm/releases.json` names a release and a marker is left.

**Amended 2026-12-26: where the locks fetch from.** Nix takes a package from the address that its entry in a
lock names, checked only by the hash beside it. `checks.lock-sources` runs the framework's script (its D102)
over every npm and Cargo lock of this repository, found by name: an entry is the package that its place
names, at its address on registry.npmjs.org or crates.io, with its hash, or it is linked from the store or
the project.

**Amended 2026-12-27: a name is made by an empty stand-in.** The archives themselves were to be staged by hand first, and rejected, so
that the workflow could stage them again with npm's provenance. They are 0.5 GB, and npm's pages do not say whether a version that
was rejected can be staged again. A stand-in with a version of its own makes the name as well (`docs/npm.md`, "Before the first release").

**Amended 2026-12-28: a stand-in is rejected last, and a tag is signed.** The stand-ins were to be rejected before the tag was pushed.
In the framework's first release npm then dropped the names, and their trusted publishers with them: a name lives only while something of
the package waits or is published (npm's pages do not say so). So they go once the first version is published, and `npm-staged` lists them
apart from what is wrong. A release's tag is a signed one (`git tag -s`), as the framework's are; `jj tag set` makes one without a signature.

**Amended 2026-12-28: the first release, `npm-2026-12-28`.** All 65 packages went out this way: the build took six minutes, the staging
seven. The command line asks for the second factor for each version that is approved or rejected, so both go through a batch on npmjs.com.
"Disallow tokens" is not set on the packages: that takes a confirmation for each, and npm ends direct publishing with tokens that skip the
second factor for everybody on 2027-02-28 (github.blog, changelog of 2026-12-14).

### L75. The lock moves to framework 41bdb99: how each language is typed (2026-12-25)

- **Lock.** `paidia` moves to the framework's `41bdb99`, and both npm locks are written again: the command
  `paidia-test-server` is gone. Its `docs/migrating.md` lists what changed; of that, only the manifests'
  `editor`, below, the browser tests, and the code that a crashed worker's run ends with (`worker-failed`, its
  D226), which a check of Python's expects, touched this repository.
- **`quotes`.** The editor now reads the whole `editor` of a manifest (its D227), and without `quotes` only
  `"` closes itself. A language names `'` too where, before a blank or a closing bracket, it can only begin a
  string or a character; JavaScript, TypeScript and Go also name the backtick. Not named: a type variable
  (OCaml, Standard ML, F#), a lifetime (Rust), a quoted list or name (the Lisps, Haskell's `'[]`), a
  part of a name (Agda, Lean, Rocq), Nix's `''`, and Elixir's charlists, which are written `~c"…"`. Forth and
  Logo name none: Forth's strings begin with a word such as `."`, and Logo's `"word` has no end.
- **`indentAfter`** has the texts after which the formatter of the language, or its usual style, puts the
  next line further in: Python's `:`, Ruby's `do` and the `|` after its parameters, OCaml's `=`, a label's `:` in
  assembly. A language whose brackets hold every block names none. Left out: a word that also ends a block's end
  (Fortran's `do`, for `end do`), and one after which the lines stay where they are (`with` of F# and OCaml, Nix's `in`).
  Haskell's `->` is there for its alternatives and functions, though it also ends the lines of a long type.
- **One printer.** `languages/print.ts`, which gathered whole lines for nine workers, is gone, and so is Lua's
  own buffer: the framework's `print()` does it, also for a program that never yields. A part of a line may
  come before its end. clingo, MiniZinc and Nix, whose outputs share a run, print through
  `languages/shared-run.ts`, which hands each write to the `print()` of the output that shows it and keeps
  the text for one that asks later. A Common Lisp program has a worker of its own, which gathers what it
  sends to the run's by the same count (500 writes, and one more for each 40 ms): a loop that prints without
  end would send faster than the other reads, and a Stop would wait. More than ten
  languages still gather what their programs print by themselves, Go, PHP and Ruby among them.
  **Amended 2026-12-25 (L76).** None of these does now but R. The count of a program with a worker of its own is
  `languages/gather.ts`'s, for Common Lisp too, and it begins with 10,000 writes, not 500.

### L76. Every language prints as the framework does (2026-12-25)

- **The fault.** Twelve languages sent their first writes at once and never earned one back. After a long
  print, of two lines printed together the second waited for the next write, however long the program
  computed: a progress line came late, or not before Stop.
- **`print()`.** BQN, egglog, Go, Logo, PHP, Ruby, the shell and Uiua print by the framework's, and have no
  buffer, count or timer of their own. Ruby, before a program sleeps, and egglog, before a schedule, send
  what `print()` holds by an `emit` of nothing. egglog's verdicts in a row stay one item, sent before the
  next text, before a schedule, or with a check 40 ms after the last.
- **A program in a worker of its own** (ClojureScript, Common Lisp, C#, F#, Dart, Twelf) posts to the run's
  worker, which prints. What it posts is counted in `languages/gather.ts` by `print()`'s rule, one more for
  each 40 ms, but from 10,000 writes, not 500: the run's worker is free to read them, and a burst before
  an endless loop is shown whole.
- **R** keeps its own buffer. A library that R finds only as the program runs makes the program start again,
  and what it had printed is withdrawn, for which each item needs an `id`; `print()` gives none. Items with
  an `id` do not join, and a page sets each apart: so R sends whole lines at once, and 50 of them, not 500,
  counted by `gather.ts`.
- **Left as it is:** `languages/command-worker.ts` (clingo, MiniZinc, Nix), whose count of 500 messages
  begins anew each second and holds reports as well as text.
- **Seen by a reader:** a part of a line may come before its end, and lines after a long burst come at once.
  After more than 500 writes by `print()`, the last of the burst wait for the next write or the end.
- **Checked** by a case in each language's behaviour or input check (`languages/late-lines.check.ts`).
- **The browser tests' Chromium** is the full browser (`channel: "chromium"`), as readers have it, not
  Playwright's `chrome-headless-shell`, which loses its page when an engine crashes.

### L77. What every language shares is written once (2026-12-25)

- **How a program ended** is one sentence, `languages/ended.ts`: "The program ended with exit status 3." Six
  wordings said it before, and Python and Ruby said nothing. Erlang's and Elixir's nodes answer the status
  alone. The protocol has no word for it. Go keeps `exit status 3`, which `go run` prints, and Prolog `% halt(3)`.
  **Amended** by L86: Prolog says `halt(3) ended the run.`
- **A test in a browser fails if its page breaks the policy.** `tests/fixture.ts` listens in every test, not
  only where a spec asks, and Biome refuses Playwright's own `test` in the specs. A test that provokes a
  violation names it. The framework's `/testing` stays without it: a site's tests may break their policy on
  purpose, and Playwright is theirs to choose.
- **`outdated`** prints for each toolchain the version here, the newest one and where it asked, and changes
  nothing. It builds the list (`packages.toolchains`) when it runs, so the dev shell reads no manifest.
  Each language's module names the source in `toolchains`, beside the version; `checks.outdated` holds
  that every package has one, or a reason for none. It asks Git hosts by Git's own protocol, whose answers
  have no limit an hour, and npm, crates.io or a page of releases where a tool has no tags. A release is a tag of
  numbers in the form that the module gives, as the newest tag of many projects names no release. A candidate
  here is behind the release of its number, and no newer candidate is told of. For a
  toolchain at a commit it compares with the branch. GHC is asked at its mirror: its own host answers
  no program.
  - **Amended 2026-12-27.** The list also has the grammars and libraries that are pinned beside a toolchain, the WASI
    SDK, TeaVM and rust-analyzer. A release may be one number (`wasi-sdk-35`) where the version here is one. Scala
    is asked at its own repository, since the fork that is built (L30) has no tags of its own; the fork's branches have a row.
- **The manifest's `version`** is the language's (Rocq's 9.1.0, not coq-lsp's 0.2.4) or names the tool
  (`Chibi-Scheme 0.12`), since the npm package's README shows it. JavaScript's names
  TypeScript, its editor's tool: the edition is the reader's browser's.
- **An example runs once**, in the conformance kit. `<id>-examples` is left where a script does more.
- **Brackets** stand in a manifest's source only where they are not the default.
- **No stand-in for the kit's world.** The worker of the framework's kit has a location and compiles from the
  bytes, so seven engines need no address of their own. The frame serves every module as `application/wasm`,
  so none is compiled a second time. **Amended 2026-12-26.** No package has code for Node.js any more: there a
  worker imports from `blob:` URLs and starts workers as in a browser (the framework's D234). A worker that a package
  starts comes from `languages/nested.ts`, those of `command.ts` too.
- **Left as it is:** `languages/_remote/child.ts` reads LSP's frames itself. The framework's `FrameDecoder`
  throws at a message over its limit, and an answer that is too large must become an error of that answer.

### L78. A package names what is in its files, and shows its notices (2026-12-25)

L74's check held each package to what its own module said. A review of what the files hold found 44 packages
with a library whose notice was missing, and most of those with a `license` that did not name it.

- **The check looks into the files** (`npm/licences.ts`, in `checks.npm`). A row is a well-known library, by
  words or numbers that its compiled form keeps, the words its notice has, and its licence. A second table has
  the words of each licence: a `license` may name none whose text is not there, and one that asks for the
  source must stand in `<name>.SOURCE.txt`. Each crate that a notice lists must be allowed by `license` too.
  It cannot see a library that nobody made a row for: `docs/npm.md` says how one is added.
- **One helper for each origin**, so that what is found once holds for every language. musl's `COPYRIGHT` does
  not repeat the notices of Sun and TRE, which are in its files (`_musl.nix`). GMP's licence does not name GMP
  (`_gmp.nix`), and Emscripten's does not name the MiniLZ4 that it adds to some programs (`_mini-lz4.nix`). A
  Rust program's file lists what cargo links, and Rust's standard library with the crates in it
  (`_crates/notices.nix`). A Shiki grammar has the notice of the project it comes from, where it had Shiki's
  alone (`_grammar-notice.nix`). They are derivations of their own: a mended notice compiles nothing.
- **`license` names the identifiers of the list** in `.claude/rules/licences.md` and no other
  (`checks.licence-names`), and what is allowed for one part is allowed in its package only. The table there
  has those parts, all allowed by the author on 2026-12-25: data in Typst (citation styles, hyphenation patterns, a
  syntax definition), the declarations of the DOM in TypeScript's compiler, memprof-limits in Rocq, and the names
  `BSD-3-Clause-Open-MPI` (R) and `W3C-20150513` (WebAssembly).
- **Slovak is not hyphenated in Typst.** The patterns for it in the crate `hypher` are under the
  GPL-2.0-or-later, which the crate does not say, and the list has no such licence. The build leaves them out.
- **The changes come with the source.** For a part under the LGPL, GPL or MPL that is patched here,
  `<name>.SOURCE.txt` ends with the patches, so that who holds an old package has the ones it was built with.
  `rocq-server`, which is no npm package, gives the address of its source alone, without its one patch.
- **PHP** is under the BSD-3-Clause since 8.6, and no package names the PHP-3.01 any more (L20).
- **`reuse lint` is a check** (`checks.reuse`), and `LICENSES/` has the texts, as in the framework (its D73).

### L79. JavaScript, TypeScript, ClojureScript and Gleam say what went wrong, and where (2026-12-25)

- **An uncaught error** of JavaScript and TypeScript prints as Node.js prints it: its class, its message, up to ten
  calls of the reader's own functions (`at divide (main.js:2:22)`), its own properties, its cause and the errors
  of an `AggregateError`. A mark in the editor stands at the innermost call in the reader's lines, so an error
  inside hidden code marks the line that called it. For that an error keeps 200 calls, not Chromium's ten
  (`Error.stackTraceLimit`). The calls are read from `error.stack`, in the forms of
  Chromium and of Firefox and Safari (`languages/javascript/stack.ts`). The hidden lines before and after the
  reader's are named `setup.js` and `after.js`.
- **`console.log(error)`** has all but the calls. They differ between browsers, and what a program prints is
  what an example expects.
- **`console.table`** gives the framework's table, with Node.js's columns. It has at most 10,000 rows, 100
  columns, 1000 characters in a cell and a million in all, since the host ends a run that sends more than a
  message holds; a line after it says what is left out (`... 490000 more rows`). A program that prints more than
  200 at once gets the later ones as text.
- **ClojureScript's `js/console`** prints a ClojureScript value as `prn` does, in each of its methods. Such a value
  is no table: a program gives `console.table` what `clj->js` makes of it.
- **ClojureScript** tells the chain of `ex-cause`, each with its place and data.
- **Gleam's Run** has the words that its tests have ("expected 3, got 2"), from one function, with the mark. The
  code of a failed `assert` is told only where it is the reader's or the tests', not a package's. A
  warning goes with the run, on stderr, as `gleam run` prints it, and as a mark; those of hidden lines do not.
- **The editor knows `esnext`.** Chromium, Firefox and WebKit, as Playwright has them, run all that TypeScript
  declares there, `Temporal` included; Safari does from 27.3 on (2026-12-14), and an older one says of `Temporal`
  that it is not defined. Decorators, which none runs yet, are compiled.
- **Check counts type errors; Run does not.** A program with a type error gets a failed verdict `main.ts`,
  with each error's place, and its tests run all the same: Node.js runs such a program too, and the reader
  sees both. The page's hidden lines count too: an error in them fails every reader's check, and the verdict
  names it (`setup.ts:1:7`). The types that it needs, also of a site's own libraries, load with the first check.
- **A test marked `todo`** runs, and its failure does not count, as in Node.js. It has no verdict, as a skipped one
  has none. **Amended 2026-12-26 (L92):** both have a verdict, "skipped".
- **No libraries in ClojureScript.** A site cannot add any, and the description says so. One would have to be
  compiled by ClojureScript's JVM compiler with the runtime, for each site.

### L80. OCaml, OxCaml, Standard ML and .NET say what a program does (2026-12-26)

- **OCaml's program has files, in memory** (`languages/ocaml/files.ts`). The runtimes of js_of_ocaml and
  wasm_of_ocaml ask Node.js for files where there is one, and refuse them in a page. The glue stands in for
  that part of Node.js, so both toplevels read, write, list and `exit` through the same code, with the same words
  for an operation that fails on a file. (What a closed channel still answers, its length or its position, a seek
  in a standard one, and `/static`, which WebAssembly lists in the root, are each runtime's own.) A file, and a
  channel open on it, lasts as long as its session, or one run. The input is at its end: `read_line` raises
  `End_of_file`. There is no shell: `Sys.command` gives 127.
- **`exit` ends the run**, and a status that is not 0 is named, as in every other language (L77). `exit` raises an
  exception here: inside a handler that catches every exception, the rest of that definition still runs, and a
  loop around such a handler goes on until the time limit.
- **A recursion without an end is a `Stack_overflow`.** `--effects=cps` keeps the stack on the heap, where
  such a recursion took all of the memory and ended the worker. `_ocaml/js_of_ocaml-stack-depth.patch` lets
  each call that is no tail call know its depth, and refuses the one of four million. It costs a program that only
  calls itself: `fib 32` takes 85 ms, not 42, in WebAssembly, and 160 ms, not 140, in JavaScript. A sort and a loop
  cost the same as before. JavaScript's own stack can end sooner: a recursion a million deep runs in
  WebAssembly, and overflows in the JavaScript of Chromium and Firefox. Each effect handler counts anew, so a
  recursion that installs one at every level still takes all of the memory.
- **An `int` has 31 bits**, 32 in the JavaScript toplevel: a value of WebAssembly's garbage collector has no
  more room. The descriptions say so and name `Int64`. Boxing larger ones would be a backend of our own.
- **Merlin knows what a run can use.** Its interfaces are those of the units that the toplevel exports, so
  `Unix`, which QCheck needs, is unbound in both.
- **OxCaml is 5.4.0-ox9**, with Merlin 5.6.1-504+ox and js_of_ocaml 6.4.1+ox. Its type checker keeps the ids of
  its diagrams in 30 bits by itself, so two patches are gone. Many of its packages are now directories of the
  compiler's repository (`x-subpath`), which opam-nix does not read: `_oxcaml/toolchain.nix` enters them.
  `Stdlib_stable` and `Stdlib_upstream_compatible` are linked, for functions on unboxed numbers.
  **Amended 2026-12-27.** `opam-nix` (`afacdaa`) and the official opam repository (`fc21be1`) are at their newest
  commits. The solution is the one of before, with the same 171 derivations, so the package did not change. OxCaml's
  own repository has nothing after 5.4.0-ox9. opam-nix does not read `x-subpath` yet, so what enters those
  directories stays. `wasm_of_ocaml-open-lib.patch` is in js_of_ocaml's development version, after 6.5.0, and goes
  once OxCaml has a release with it.
- **`[@zero_alloc]` gets a warning** in OxCaml. Only the native compiler checks it, and a page runs bytecode.
  OxCaml's alert on `Effect.perform`, that it may fail on js_of_ocaml, is off: with `--effects=cps` it works.
- **Standard ML** has more of the Basis library, written in the language itself (`languages/sml/basis.ts`), and
  SOSML is changed in place as it loads (`languages/sml/engine.ts`): how reals behave, and where an error is. The
  description names the structures there are; a list of what is missing would never be whole.
- **C# and F#** print a build's warnings about the reader's lines, in their order, before the program's
  output. F# no longer names `.fsx`: a script's directives mean nothing to a compiled program.

### L81. Haskell, Koka, Agda and Effekt: what a reader meets (2026-12-25)

- **Effekt 0.90.0**, built as L25 has it, with new hashes and no other change.
  `import args` gives an empty list, where the program ended in a JavaScript `TypeError`.
- **Haskell's GHC is the newest build of 9.14 for WebAssembly**, of 6 December 2026, and the manifest's
  `version` is what it calls itself: `GHC 9.14.1.20261206`. The release 9.14.2 has no build for WebAssembly, and
  one of our own would be a port to maintain (rule 8). So `outdated` names 9.14.2 until a build of it is
  published. The Compile output equals native 9.14.2's byte for byte, and `packages.haskell-ghc` is that one.
  It has an input of its own (`ghc-wasm-meta-haskell`): Koka, Agda, Rzk, ShellCheck, nixfmt, Ruby and Twelf
  build with the older one and would gain nothing from building again.
- **Agda's editor answers from the last check.** A check asks in its one run for what the opened modules and
  the text's own hold, with the types, and for the goals' contexts. Agda does not list what a `private` block
  defines, so a hover on such a name says nothing. Before, a hover asked Agda anew and took seconds
  each time; now it waits for the check of its text at most. Completion offers the
  names in scope at the last load that worked, with `using`, `hiding` and `renaming` as the text has them, and
  after `Nat.` that module's; before, it knew keywords and the words of the text.
  - The worker gives Agda the next command once it has answered the last: Agda then polls its stdin with no
    time limit, and until then hears that there is nothing yet. So the questions follow from the load's
    answer, and a load that failed gets none: Agda would load the text anew for each.
  - The diagnostics wait for the questions, so these are cheap. Types are as they are written, not computed:
    the type `n ≡ n` of a computed `n` = 10,000 kept Agda busy for over 90 s. Nothing is asked about
    variables, for which Agda looks for names like theirs. The questions end after a quarter of the time that
    the load took, or half a second. For 150 lemmas of two variables each, over three modules of the library, a
    check took 7.9 s, of which 1.1 s for the questions (0.6 s of it for the names of `Data.Nat.Properties`).
  - **Amended 2026-12-27.** Where an Agda stays (L27), the diagnostics no longer wait for the questions, which then
    have no limit.
- **Agda's messages** name the reader's file without the package's directory. For a module that is not there
  they say what the playground holds in place of the directories where Agda looked.
- **Koka's compiler stays between runs**, built as a reactor as its language server is
  (`_koka/playground.patch`, about 60 lines). A run started a compiler anew and loaded the core library, in
  over a second; now it takes 0.05 to 0.2 s (`std/time`: 3.2 s before). The standard library's modules are
  evaluated once in a worker and set back to their first state before each run: a browser keeps every module it
  evaluated, so a fresh set for each run grew the worker without end. A site's own modules (`sources`) are
  evaluated anew with the program, since they may keep state in any form; the worker grows by them with each
  run. Without them it holds after 200 runs what it held after 100 (`koka-examples`). The precompiled modules have a later time than any other file: without times
  the compiler took them for outdated once it had copied them, and checked the core library from its source.
- **What a Koka program says of itself.** `trace` prints a line to stderr. An assertion names its line there
  and as a diagnostic. Files, an input at its end and a recursion too deep each get a sentence, and no message holds
  frames of generated files or the package's directories. `std/num/random` works: it looked for `window`,
  which a worker lacks (`_koka/library.patch`, about 30 lines).
- **Koka's columns are UTF-16 units**, in the compiler and in the language server (`_koka/columns.patch`, one
  function), where `koka` counts bytes. The layout of a program compares columns, so the two must count alike,
  and a line that is lined up behind `"é") {` is read as it looks. `koka` refuses such a line.
  - **Amended 2026-12-27.** Koka is at `d370c01`, the head of `dev`, built by the same GHC; the release 3.2.9 has no
    compiler for the browser. `std/data/imap` and `std/data/iset`, maps and sets with integers as keys, were
    empty before. `std/os/task` runs, one task after another, and `std/core/bslice` can be imported. `show` writes a
    `float64` as the shortest text that reads back as the same number: `0.1 + 0.2` is `0.30000000000000004`,
    where it was `0.3`. The guards of a match must have one type.
  - The compiler still makes wrong JavaScript of some self tail calls, so a run still refuses them. A few more
    programs have one now: a call behind the last guard of a match becomes a loop too, and one that swaps two
    parameters there ran before and is refused (Koka's test `cgen/specialize/branch.kk`). Of Koka's 258
    test programs this is the only one that was right before and is not now; nine others became right.
  - Every external of the library has JavaScript now: `_koka/library.patch` gives it to the two of
    `std/os/process`. So a program that starts a process or writes a file gets an exception, which it can
    handle, with the sentence that a playground has none.
- **Haskell's completion works while a line is written.** GHC gives no names for a module that does not parse.
  The worker puts `()` in place of the word at the cursor, then leaves out the declarations where GHC's errors
  are, at last all but the imports (`languages/haskell/completing.ts`). After `M.` it offers what `M` names
  there, and nothing else; an unqualified word gets no name that is in scope only with a qualifier.
- **Haskell's grammar is language-haskell's own** (2026-12-27), at a commit, in place of Shiki's older copy of it. `\cases`,
  `type data`, package imports, a GADT whose `where` has a line to itself and several declarations on a line are
  coloured as what they are.
- **Haskell's WASI shim is the one that GHC's own scripts load today** (2026-12-27): a file has the time at which it was
  written (`getModificationTime` said 1970), and a small write to a file no longer copies it whole.
- **A wait that nothing ends is heard in Haskell.** `newEmptyMVar >>= takeMVar` and `atomically retry` ran
  until the host's time limit: a native runtime collects garbage when every thread waits, and so finds them,
  but this one returns to JavaScript first. The driver looks ten times a second and collects itself.
- **A Haskell module may have any name**, and its `main` runs; `module Foo where` ended in "Could not find
  module `Main'". GHC compiles the reader's file from its own directory, so no message, backtrace or compile
  output has a path to take out.

### L82. C, C++, Rust, Go, Zig, Fortran and the assembly languages say what is so (2026-12-26)

- **Go: nothing that `go test` fails by running it passes.** An `Example` with `// Output:` is judged by what it
  prints, a `Fuzz` by the values it adds itself, each kind in a process of its own. Go's `testing` runs the
  tests and the fuzz tests; the examples are run by our `main`, since `testing` writes what a failed one
  printed into its report as it is, and a line of that could give another example its verdict. What `go test` refuses before it runs a file (a wrong
  signature, `Testadd`, an output comment that is not the last) is refused in its words. The rest of `go vet`
  does not run: its program is 3.1 MB more to download. `languages/go/functions.ts` reads the
  functions and the comments in them, since the compiler hands out neither.
- **A skipped test** is a verdict that has not passed, "skipped: " and the reason, in Go and Zig. No verdict
  left a page with "Nothing to show."; a passed one, as in Zig before, counted a test that nobody ran. The
  verdict gets a word of its own with the framework's next lock (its D237); `skipped` in `languages/checks.ts` is
  the one place to change. **Amended 2026-12-26 (L92):** it has that word, in every language whose tests can
  be skipped. Zig's stay failed ones.
- **"Tests"** is the title of a page's tests in every language that has them, from one row (`modules/languages/_tests.nix`).
  Thirteen said "Checks", Zig "Tests", and Agda's "Check" is another thing: whether the text is right.
- **Fortran**: a line that a program writes to its standard error has its end with it. The worker held the end back, as it may begin the
  runtime's own last words; those come with theirs in one write. What Flang's parser expects at one place (`'=>'`, `'('`,
  `'='` and `':'` for `pirnt *, i`) is one problem in the editor; the page's text of the errors stays Flang's.
- **The assembly languages.** A program without an instruction ends with "There is no instruction to start at.", as RISC-V's and
  MIPS's did (NASM's ended with `[object Object]`, the others with a fault at address 0). What the assembler warns of a program that it builds
  stands before the program's output, and is a diagnostic of the run: `mov al, 300` cuts the number, and a page
  without the editor said nothing. RARS and MARS report no warning of a program that they accept. Help on an address is in the syntax of the text.
- **LLVM IR** marks what it says of a line: each output gives the errors and warnings of the text, what stops the
  program and what stops the interpreter as diagnostics too, as the assembly languages do. The description says that the
  interpreter has 17 functions of the C library: `scanf`, `fputs` and `fprintf` would each need C's streams there.
- **One LLVM.** The assemblers of ARM and of x86-64's GNU syntax are built from the C package's source, compiler and
  options (`modules/languages/_cc/toolchain.nix`), so C, Fortran, LLVM IR and both assemblers are 23.1.8 and move together.
- **Rust** is 1.101.0's library and rust-analyzer's crates 0.0.373. The description and README give examples of
  what it does not check without `cargo check`: ownership, borrows, lifetimes, variables without a value, private names,
  operators that a type does not have, most of rustc's warnings. They say that it is not all: a type that does not exist in a
  signature and two functions of one name pass too. `rust-examples` holds what is named, so
  crates that learn one of them fail it. The analyzer's configuration is written out: its experimental
  diagnostics stay on, as names and methods that do not exist are among them. Equal diagnostics at one place are given once.

### L83. Scala, Java, Erlang and Elixir: what a run shows (2026-12-26)

- **Each Scala program is linked from nothing.** Scala.js 1.22.0's optimizer keeps the classes of the last link,
  and fails on the next one if a class came with its parent: a program that prints after one that does not
  crashed the worker. The optimizer is off now (below), which alone avoids that. Nothing else is kept either, so
  that no program depends on the one before; it costs no time that shows. The fault is the linker's, and not
  reported yet: the author's to send.
- **Scala's program linker has no optimizer, and all of Java's checks.** The optimizer loses the line of a call
  that it inlines (`List().head` had the library's), and the fork linked without checks, so an index outside an
  array gave `undefined`. Measured in Node.js, before and after: recursion, a `while` loop, a map and a list
  take the same time; a sort of 2,000,000 numbers 0.77 s for 0.12, a sieve of 5,000,000 0.28 s for 0.11,
  100,000 lines printed 2.3 s for 0.4. A run after the first takes 0.3 s, as before.
- **What a Scala program prints comes at once and on its own stream,** also through `System.out`,
  `System.err` and `Console.err`. The runner is an object of ours, started before the program, that sets the
  streams of `java.lang.System`. It gets the program's arguments to `main`, so `@main` methods with
  parameters work, and one may be called `run`. What a timer prints after the program's end is not shown. A stack
  that runs over ends the program, also inside a `try`: V8 lets no WebAssembly catch that error.
- **What of Java is missing in Scala is said where the program names it.** Scala.js has a part of Java's
  library, but the compiler reads the whole. The linker finds the rest, and its words are for people who know it.
  Where a part of the library needs what is missing, the sentence names both, at the one that the program names.
- **Java's missing parts.** The public classes of `java.base` that the class library lacks, 833 of 1391, are a
  list (`missing.ts`), checked against the JDK and the built module. A program that names one is told so, if Java
  would have found it: by its full name, by an import, or in a compact source file, which imports them all. For
  any member that javac does not find in a class of Java's, the answer keeps javac's words and adds that
  this playground may lack it. An overload that is missing has only javac's words.
- **A deadlock in Java** ends the run as an error with a sentence. The JVM would wait for ever.
- **JUnit's part grew** by what a course's tests use (L67). The names that are still missing are said by the test
  that uses one, as is a form of an assertion that is missing. That test fails alone: the methods whose text the
  compiler refuses are taken out, and the rest is compiled again. Classes may be nested to any depth. What a test
  throws first is its verdict, whatever the methods after it throw.
- **AtomVM's heap.** AtomVM reads a message and a literal into a fragment beside the heap, and the next
  allocation copied the whole heap to join them. A small message is copied into the heap when there is room;
  fragments are joined once they are 32, or a quarter of the heap. The patch grew by 36 lines for the literals and 17 for
  the messages: accepted, as nothing outside the virtual machine can mend it.

| Lines, in ms | 5,000 before | after | 20,000 before | after |
|---|---|---|---|---|
| Erlang on the BEAM reads | 178 | 96 | 1331 | 300 |
| Erlang on AtomVM reads | 1063 | 132 | 17542 | 374 |
| Elixir reads | 147 | 158 | 1771 | 303 |
| Erlang on the BEAM prints | 243 | 398 | 796 | 455 |
| Erlang on AtomVM prints | 604 | 292 | 8265 | 1297 |

In Node.js on 16 cores, at a load of 20 to 40, which moves a time by half.

- **Elixir's types.** Elixir infers the types of its library when it compiles it, and keeps them in a chunk
  of each module (`ExCk`) that the archive left out. With it, a call such as `String.upcase(1)` has its warning.
  The archive is 3.85 MB compressed, for 3.72.
- **Erlang's documentation** has 1858 functions, for 1580: also those that OTP documents as another name of one, with
  that one's text. It is 368 KB compressed, for 342.

### L84. Python, Ruby, PHP, Lua and R: what a reader meets (2026-12-26)

- **Lua has C's own streams.** The framework's D45 has a prelude in Lua that put functions of its own in the
  place of `io.read`, `io.write` and `os.exit`. Now `engine.ts` answers WASI's calls that read, write and
  end a program, so `io.stdin:lines()`, `io.stderr`, `warn` and `os.exit` are Lua's own. The prelude sets
  `arg` and `require`, no more, and an error for a missing file names the program's line, not the
  prelude's. A status other than 0 is told on stderr. `os.exit` ends the program by an exception of the
  host, so what the C library still has to print is flushed first. A site's module that calls `os.exit` as
  it loads stops the build. `checks.lua-behaviour` takes the place of `lua-input`. Printing takes twice the
  time, since each piece is a call of WASI's: 0.4 s for 100,000 times `print(i, "x")`, where it was 0.2 s.
- **Lua's completion knows the text's tables:** the fields of a constructor, `function T.f`, `T.x = …` and
  `self`, read from the text by place, not by a run. A table with a metatable has the fields of the table that
  this names too, as `setmetatable({}, Dog)` and `setmetatable({}, { __index = Dog })` do. Where the text does
  not say which table that is, every method of the text is offered.
- **Python's `sys.stdout` is Python's own,** a text file on the descriptor 1, as `python -u` has it; it had no
  `buffer`, `fileno()` or `reconfigure()`. Each program gets a new one, which is its `sys.__stdout__` too, so what it
  changes is gone with it. 100,000 prints take 0.2 s, where they took 0.5 s.
  - All programs share the descriptors 1 and 2 of the one interpreter. One that closes them, or puts a file
    over them, has them so only while it computes: they are exchanged with the rest of what is its own, and
    are the page's again when its run ends, also that of a cell.
  - At a program's end its streams are flushed, as Python does: `io.TextIOWrapper(sys.stdout.buffer)` keeps
    text until then. A traceback that `sys.stderr` cannot take, since the program closed it, is shown all
    the same.
  - **Amended 2026-12-26.** The flush reached `sys.stdout` and `sys.stderr` alone: a wrapper or an `open(1, "w")`
    that a program left open lost its text, and no `atexit` handler ran. Now a program without a session that ends
    by itself, by an error or by `sys.exit` does what Python does at its end. Its `atexit` handlers run, the last
    one first, then the finalizers of `weakref` and the handlers of `logging` that it made. Then what its names hold
    is freed, also by a `__del__` that prints (L73 dropped that), and its streams are flushed. All of it is shown.
    A finalizer whose `atexit` is false does not run then, nor as its object is freed.
    An error in a handler is told on stderr and leaves the program's status. Each program has a list of its own,
    since all share one interpreter. What is awaited there, as the `finally` of an unfinished asynchronous
    generator, still runs for nobody (L73). None of it happens after Stop, in a check, whose output nobody sees, or
    after a cell of a session.
  - What a module registers as it is loaded is not the program's where the module stays for the next one
    (a library, Python's own modules): it was loaded once, and a handler that closes what it has would close it for every
    later program. It does not run. What such a module registers later, in a call of the program's, runs at
    the program's end.
  - The collector frees the garbage of all programs at once. So it also runs whenever another program's turn comes, for
    the one that computed: a `__del__` prints with its own program, and never with the one that ends. An object that a `__del__`
    makes anew is held until its program computes again. With little in memory that takes 0.1 ms for each exchange,
    and the collector passes over the libraries that are loaded once no program is there. Neither a run of an empty
    program nor of one that imports numpy takes longer for it.
  - The collector looks through all that the programs hold: 300,000 objects take it about a tenth of a second. Where it takes
    more than 2 ms it runs between two programs for a tenth of the time at most, and always before a program begins and
    after one has ended. What it finds after several programs computed is nobody's, and what that prints is shown nowhere:
    whose it was cannot be told. What a `__del__` does meanwhile counts as the collector's time. A collection
    that Python begins by itself between two of these, or a program with `gc.collect()`, may still free another
    program's things, and then shows what they print.
- **Python's time zones** are Pyodide's wheel of `tzdata`, in every package (0.2 MB, lazy). The package's lock
  file says that it gives `zoneinfo` too, so a program that imports that gets it. One that gets `zoneinfo` by
  another way, such as `importlib.import_module`, has no zones.
- **Python that nests too deeply.** The browser's stack ends before CPython's own guard does, for
  code in C that calls itself (`repr` of a list 100,000 deep, `json.loads`). The interpreter cannot go on
  after that: its worker starts anew, and the run says so in a sentence. CPython's guard counts bytes of
  WebAssembly's memory. With 100 kB for them the same programs still ended the stack, while a
  recursion through `sorted` stopped after a tenth of its depth, so its limit stays.
- **R's `readline()` without input** gives "", as R that runs a file does. It took the program's next line.
- **R's plots have no letters for Chinese, Japanese and Korean,** which are boxes. A font with all of
  them is several megabytes; the description says it.
- **Ruby's Minitest shows both values of a failed comparison,** however long. For values of more than a line it
  asked the program `diff`, which a page lacks, and the reader got that error in place of the values.
- **Ruby is 4.1.0,** a day after its release (`modules/languages/_ruby/ruby.nix`). What it changed here:
  - Prism is Ruby's own library now, `Ruby::Prism`, and the gem `prism` a second copy of it. `require "prism"`
    gives the library under the gem's name.
  - `tsort` is a gem of Ruby's distribution, so the package takes it from there.
  - Prism's own hash is written after xxHash's specification, which only its source says. xxHash's notice is in the
    package.
  - The tool that writes the parser's tables for a cross build is made with the build's own compiler: Ruby's rule
    took the compiler for WebAssembly.
  - The package is 3.1 MB with brotli, 0.4 MB more: `ruby.wasm` 1.9 MB, the rest the library and the signatures.
- **The descriptions** of PHP and R name what is not there. Those of R and Python name a site's own packages as
  far as 200 characters go, then how many more there are: a description may have 500, and a longer one stops the
  build.

### L85. The proof assistants: what stops, what goes on, and what each lacks (2026-12-25)

**A run that is stopped computes nothing more,** on either server. A cancel ends the request, not the check.

- **Lean** hears nothing while a command runs a program. After Stop the adapter closes the document, which
  ends its file worker, and opens it again up to the command that Lean was at. The page marks that command:
  the text from there on is checked once it changes or runs again. An edit of a command that still runs a
  program (`#eval`, `run_cmd`, `native_decide`, also behind `open … in`), or of something above it, also opens the
  document anew. A check that ends within 250 ms is left alone. An elaborator that the text itself defines and
  that never ends is left only after Stop: nothing says that it hears no edit.
- **Rocq** (coq-lsp) hears a cancel in most sentences and then computes them again; in some, `Compute` by its
  virtual machine, it hears nothing until the end. So after Stop it too has the document up to the sentence.
  Where it says nothing for a second after Stop, or after an edit of the sentence it is at, the worker
  ends it and starts another one, with every document and what waits for an answer. It checks all of them again:
  MathComp takes seconds. What is computed for another document goes on, and a run that is stopped while it
  waits for one is left once Rocq comes to it. coq-lsp gives "printer interrupted!" for a goal that is asked for
  while it is at a sentence that it leaves slowly, such as a `Require` of MathComp: the worker asks again once all
  is checked, since each request makes it check that sentence from the start.
  In the browser the page starts the worker anew, as before.

Goals after the place of a Stop are answered with an error that says so, on both.

**Lean's `main` runs as `lean --run` runs it,** in a process of its own (`languages/lean/program.ts`), after the
document is checked. Why: within the server's `#eval`, `IO.Process.exit` ended the file worker and with it
the server, a stack overflow lost what was printed, and the time of a long print grew with its square.

- Where it stands does not matter: behind `… in`, in a section or a `mutual` block, or as `_root_.main`. The adapter
  finds each `def main` in the text and asks Lean, by a hover, whether that is its name.
- It is a process group of its own: what it starts ends with it, with Stop and with the session.
- What it prints comes as it prints it, standard error apart. 512 KiB of it are shown, then how much more there was.
- The file of the run ends with one more command, which prints a mark: `lean --run` first prints the messages
  of the check, which the page has from the server.
- **A stack overflow** is one sentence, in `main` and in an `#eval`; what was printed stays. Lean's own account is
  a line for each call, 7 MB. A program is ended when it begins. The server's log takes 64 KiB of it a
  minute, and the document is opened again up to the command. If two documents are being checked, that
  waits until Lean names the one, for ten seconds and more where the machine keeps an image of the process.
- **Left to Lean:** `#eval IO.Process.exit 0` in a document still waits until Stop.

**Amended 2026-12-26.** What one text sets did not end with it, in both packages of Rocq. coq-lsp begins a document
with the warning settings of the sentence that it ran last, in whatever text, and after `Set Warnings "+all"` it can
begin none: "Doc.create, internal error". On the remote such a text was sometimes `ok`, also with a false theorem in it.

- Once a text has the word `Warnings`, the adapter has coq-lsp run a sentence of a document of its own before each new
  document. That sentence brings the settings back. It takes some tens of milliseconds in the browser, and a page that
  sets no warnings does without.
- While a text that sets them is still checked, one of its sentences may come between, and a library may set them.
  So where a document could not be begun, it is opened again under another name, five times at most: coq-lsp keeps
  the failure with the name. After that the run says that Rocq could not begin to check the text.
- coq-lsp says that a check failed before it says why. The adapter answers a run only once it has the reason, so a
  text whose check failed is never `ok`.
- Not another server for each such text: MathComp takes seconds to load, and the browser would load Rocq anew.

**Amended 2026-12-27.** On a remote that way back failed after a text that loads a plugin (Ltac2, MathComp) before it
sets the warnings: every other text of the page then ended with "Rocq could not begin to check this text", goals
with an error, and a hover said nothing. To go back to a state without the plugin is itself a warning of Rocq's,
which that text had made an error. The browser's build does not have this fault.

- Where a text could not be begun, or a place not be answered about, the adapter now has coq-lsp run
  `Set Warnings "-all".` in the state of the text that it was at last, which knows the plugin. That changes
  nothing of the text. Then it asks the same again, for a new document after the sentence of our own. It happens
  only after a failure, so a page without such a text does without.
- A text that is closed by then has no state. After five attempts another server takes the place of the first
  and gets every document: about 0.7 s, and seconds with MathComp. That is the last step, not the first.
- That warning as an error in a text that has set none before it comes of another text too, whose check went on
  in between. The text is begun again.
- What the reader is told if all that fails names only what helps: load the page again.
- A site's own theories do not have it either: the browser's are compiled by that build, and the remote's
  each by a `rocq compile` of its own.

**Rocq on a remote** has `all_ssreflect`, by which most books require MathComp. MathComp deprecates it since 2.5,
and Rocq says so, so the example keeps `boot`.

**Rocq in the browser**

- **The Standard Library comes at the first `Require`:** a `lazy` file (the framework's D189) of 24.7 MB. The first
  run downloads 14.2 MB, before 39. Any text with the word `Require` asks for it, so a site's own library
  that needs it has it too. Its directories are there from the start, as Rocq lists them only then.
  If the download fails, the run says so and the next one asks again; Rocq hears nothing of that text until then, as
  it remembers what it did not find. A text without a `Require` waits for none of this.
- **`Timeout`, the tactic `timeout` and `Set Default Timeout`** ended in an anomaly, since OCaml's WebAssembly build
  has no timer. They now run without their limit, and a warning at each says so. Why no limit:
  nothing there interrupts a computation but the page, which starts the worker anew. `Unix.getitimer`
  answers that a timer runs out in a moment, on which Rocq counts (`languages/rocq/timer.py`).
- **The console is quiet** when nothing is wrong: coq-lsp wrote how it starts.

**Lean, besides:**

- It reports what it finds at once (`-Dserver.reportDelayMs=0`; its default is 200 ms after an edit). A short `#eval`
  answers in 5 ms. A page hears what is still checked ten times at once at most, then once in 60 ms.
- A module that is not there is named with the libraries there are, not with the places where Lean looked. The
  description says that there is no Mathlib.
- A panic is told without a trace (`LEAN_BACKTRACE=0`).

**Rzk 0.11.6.** Before it Rzk took a closed proof of every type, by a family of topes used outside its domain. The
proof is a case of `rzk-examples`. A syntax error now has the editor's words in Check too: `incomplete command
after`, on the last word there is.

- **Each diagram says what it shows,** in the SVG's `<title>`: the definition, its points and its edges ("hom2:
  points x, y, z; edges f, h, g"). The page takes it for the image's text alternative.

Checked by a case for each: `lean-examples` (what ends by itself, what is stopped or edited, the processor at rest
after it, the quickest of 40 answers), `rocq-server-examples` and `rocq-examples` (`languages/rocq/verify.ts`),
`rzk-examples`, `rzk-upstream` (398 cases of its suite, whose expectations now give each place), and
`tests/rocq.spec.ts` (the bytes before the first `Require`, a quiet console).

### L86. The logic packages, Prolog, Elpi, clingo and MiniZinc say what they do (2026-12-25)

- **A natural deduction proof is built by its buttons alone.** deduxit's rules leave a formula of an elimination
  to the reader, whom a button cannot ask. So `languages/logic/src/natural.ts` offers an elimination once for each
  formula that is a part of an assumption in force, or an instance of an axiom such as LEM. An assumption has
  a button of its own, and each goal lists those in force. A rule that needs a formula that none has says so.
- **A proof without the classical rule is shown without it.** deduxit's search for NK begins with RAA whether it is
  needed or not. The search in NJ comes first, and NK's only where NJ has no proof. A hint is asked for in NJ
  with the steps above the goal: deduxit follows one proof down them, and one goal alone may lead back to another.
- **No button where there is no search.** LK, LJ, LM, LL and the tableau calculus offer neither a hint nor a
  search: deduxit has none for them.
- **The truth table and the tableau stay for the other logics,** and say first that they judge classically and what
  Run judges. A teacher compares the two, as in `a ∨ ¬a`; a refusal would take that away.
- **A drawing stands alone.** deduxit describes each of its drawings, line by line. A proof net and a Fitch proof had that
  above them, though it only repeats them. Since 2026-12-29 it is the `text` of every drawing, which a screen reader reads
  from the framework's version after 1.2.0 on (its D185). A countermodel is a graph with the two sentences that the graph
  does not say: what an arrow means, and what the model refutes. The worlds in words and in a table are gone.
- **An exported file is whole**, with its imports, under a line that names it. A Rocq file that needs a library beside
  Rocq's own names it. `checks.logic-rocq` compiles them in the Rocq package, with NanoYalla and rocq-deduxit
  added for the check only: neither is shipped.
- **`halt` is an end, not an error**, in Prolog and in Elpi, and one line says that it ended the run; the queries
  after it do not run. A status other than 0 still fails Prolog's run: `halt(3) ended the run.` takes the place
  of `% halt(3)`. In Elpi `halt` with terms stays an error, as `std.fatal-error` is defined by it.
- **Prolog's proof reads constraints as they are written.** `library(clpfd)` takes them apart as it compiles a clause;
  its own flag `optimise_clpfd` turns that off where a program is only read.
- **MiniZinc warns of a variable without bounds** only if a constraint or the objective reaches it, or if all
  solutions are asked for, whose number depends on the bounds that the solver chose.

### L87. Forth, Scheme, Logo, Uiua, BQN and Common Lisp: what a reader meets (2026-12-26)

- **Logo's errors name what is wrong.** A command without its input is named (`Not enough inputs for FORWARD`), where
  jslogo says "Unexpected end of instructions"; so is an operator with nothing after it. A run marks a
  bracket without its other half, as the editor does.
- **Logo's recursion** ends at 20,000 lists inside each other, always with that message, which names `REPEAT` and
  `FOREVER` as the way round. A procedure whose first command calls it filled JavaScript's stack before.
  Now every fiftieth list begins on a stack of its own. A last call takes room as any other:
  jslogo has no tail calls, and its evaluator is not changed here.
- **Scheme evaluates a program as Chibi evaluates a file:** form by form from C (`pg_eval` of `playground.c`), not in
  a thread for each form with its output kept until the form ends. What follows from it:
  - What a program prints is seen as it prints it, and stays after Stop and at the time limit.
  - A continuation from an earlier form can be resumed. As in a file, the rest of that form runs again,
    and then what follows the form that resumed it.
  - An error names the procedure and the line, and the calls that led there, from Chibi's own trace, and the
    mark is at that line. A tail call leaves no trace, and neither does a stack that ran out.
  - `import` and `exit` are Chibi's, not the driver's.
  - An error in a thread of the program's (SRFI 18) also shows Chibi's own note on it, as natively.
- **A Scheme program that begins with `import`** has only what it imports: `display` without `(scheme write)` is
  undefined, as in every R7RS program. A program without an import still
  has `(scheme small)`: a page's short piece of code needs none.
  - Where a form fails for want of a name, the run and the editor say which library has it. A
    keyword is such a name, and `'` stands for `quote`: Chibi takes `(lambda () 1)` and `'(1 2)` for calls without them.
  - A page's tests have `(scheme small)` whatever the program imports, and what the program defines comes first.
- **Each value** of a form with several is a line `=> value`.
- **Scheme's memory.** The heap grows until it has 384 MB or more, about 510 MB for a list. Chibi's collector went
  on ever more slowly near that limit until the time was up. It now ends the program once the heap cannot grow and less than a
  sixteenth of it comes free, with a message that says so. That and `(exit)` end the interpreter; the next run has its own.
  - **A long list** took four seconds for each million pairs, as each new pair searched every full part of the heap
    again. A part now notes the size it has no room for, until the next collection. A list
    without end fills the heap in about four seconds. Both are in `languages/scheme/chibi.patch`.
- **Forth's library files.** `require` finds `string.fs`, `random.fs`, `struct.fs` and `mini-oof2.fs`, as Gforth has them
  (with `glocals.fs` and `struct-val.fs`, which two of them ask for), and `ttester.fs`. They are in `library.json`,
  which is fetched for the first program that names `include`, `require`, `needs` or the like. Any other file is only "No
  such file or directory".
  - **`ttester.fs` is this package's.** Gforth's stands under a notice of its own (Johns Hopkins University,
    1995) that the licences allowed here do not name. This one has `T{ … -> … }T` over both stacks, `SET-EXACT`,
    `SET-NEAR`, `REL-NEAR`, `ABS-NEAR`, `#ERRORS`, `TESTING` and `VERBOSE`. It has not `...}T`, the words for a fixed
    number of cells and floats (`X}T`, `RX}T` and the like), `EMPTY-STACK`, `EMPTY-FSTACK`, `ERROR` and `ERROR-XT`.
- **`SEE` of a word written in C** says so, and the program goes on. Gforth would print its machine code.
- **Uiua's `&ims`** shows its picture where the program prints it, of any size, drawn as an array left on the stack is.
  The crate has it only with the feature `image`, whose codecs and example pictures weigh more than the
  interpreter. So a patch of 15 lines (`_uiua/show-array.patch`) hands the array to the package. `&gifs` and `&ap` stay
  refused: they would need the encoders of animations.
- **Uiua's `now`** is the seconds since 1970, as natively, so `datetime now` is today. In a browser the crate counts from
  when the worker began. A name without a comment completes without documentation, not with `null`.
- **BQN's help** has 38 links to other pages of BQN's site, written relative to that site. They lead there now.
- **Common Lisp** shows no value for `finish-output`, `force-output`, `clear-output`, `clear-input` and `sleep`: a
  form that only acts. The editor counts the arguments of the standard's functions only, and README says so.
- **The input examples** of Scheme, Common Lisp, Logo, Forth, BQN and Uiua name their input in the
  manifest (L15): a page can show the example with it, and the conformance kit runs it so.

### L89. Typst, SQL, jq and Shell say what is missing, and Typst's memory stays level (2026-12-25)

- **Typst's memory.** Typst keeps the results of each compile (`comemo`) and drops none by itself: each
  edit added to them until the worker ended. After each compile the worker drops what the last ten did not
  use. After 500 edits the check's process holds less than 400 MB; the check asks for less than 600.
- **The memory's end is told** as "out of memory: the document needs more than there is", and any other panic
  as "Typst stopped: …" with its reason, not as `unreachable`. The worker still ends, and the host starts another.
- **A page's words.** Typst draws letters as shapes, so a page had no text: none to read aloud, to find or
  to copy. Its SVG export has no way to carry it. A page's `<title>` is now its first words, which the framework gives
  the picture as its name, and the item's `text` has them all, for Copy and a printed page. The output
  `text` has the document's words, to select, and for a screen reader. They are read from the
  finished pages, so the text has the numbers of headings, the captions and the results of code.
  - **Lines** begin where Typst says in the page that something begins: a paragraph, a heading, an item, a line of
    code (an empty one too), a row of a table. A line that Typst broke to fit is whole again. In a script
    without spaces, such as Japanese, it stays broken where the break falls beside a function's words (`#link(…)[…]`):
    the page does not tell it from a `\` there. After a cell with several lines the next cell begins a line. Two
    columns come one after the other.
  - **A formula** is its letters in a row, italic ones as plain ones, which screen readers know. What its shape says is lost:
    `x^2` is `x2`, and a fraction reads like a product. An `alt` on the formula
    (`#math.equation(alt: "x squared", $x^2$)`) is read in its place.
  - **The `alt` of a figure or an image** is a line before what the figure holds, once where both have the same.
- **A character that no font has** was left blank in silence. It is a warning at its place. A site
  gives fonts for more scripts with `extraFonts`. The package takes none: one for Chinese, Japanese and Korean
  is larger than the whole package. Libertinus Mono (59 kB, OFL-1.1) is there for the `‣` of a list in a list.
- **The date** (`datetime.today()`) is the reader's, by the browser's clock and time zone, also at the first
  run after midnight. An offset in the call counts from UTC.
- **`#import "@preview/…"`** says that there are no packages. They would need a network.
- **SQL** shows a REAL as SQLite writes it: 3.0, not 3. A cell is a number where JavaScript writes the same.
  A line that begins with a dot is said to be a command of the sqlite3 program, and for `.tables`, `.schema`,
  `.indexes` and `.databases` with the query that answers the same. No such command is built here: they are not SQL.
- **jq's input example** has its input and arguments in the manifest: a site can show it with them, and the conformance
  kit runs it so. The framework's menu of examples brings the code alone. The note that there was no input comes
  only where the run ended well.
- **Shell** moves to Bashkit 0.25.0. What a child shell, a function and `eval` leave of their input goes back
  to the caller there without a patch. The rest stands: 0.25.0 knows only for a list of
  commands whether they use up the input (`sed 1d; cat` read it twice). `[ $x = 1]` names its line, and so do an open
  `[[` and `((`. `read -z` and four others name the option that they do not know.
  An error of a program such as `ls` has no line, as in Bash.

### L90. One WASI host, and a program that reads its input asks for it (2026-12-26)

- **One host.** `languages/wasi.ts` is the WASI of C, C++, Zig, Fortran, LLVM IR and now Ruby, whose
  `browser_wasi_shim` needed four mends of ours. It knows an environment and an input that comes while the program
  waits (JSPI). A question that fails, as at Stop, ends the run from outside: the module does not go
  on, so no destructor or `catch (...)` of a C++ program runs.
  - Koka, TypeScript, Twelf, Rzk, Shell and Nix still have the published shim or their own, and move when they are
    touched. Lua, SMT-LIB, ARM and x86-64 stay: they need a few empty functions, not a file system.
  - Agda moves last. The shim answers `path_readlink` with "not supported", and this host with "not a link";
    after that answer Agda checks its whole library again. The shim's answer has to be an option first.
- **Asking.** C, C++, LLVM IR and Ruby ask where the browser has JSPI, as Python does (L73). LLVM IR's interpreter
  cannot wait. With JSPI a program that has an input text starts as one that asks does, since Chromium gives it a
  larger stack. Erlang and Elixir ask in every browser that runs them: a read is a message to a process, which
  waits while the others run.
- **JavaScript and TypeScript** give a program what courses use: `prompt` and `alert`, as a page has them, and
  `process.argv`, as Node.js has it. `process` has nothing else but an empty `env`: a library that looks for Node.js
  finds none. `prompt` answers at once, so it cannot wait for a line.
- **OCaml, OxCaml and Haskell** read the input from the handle that every program shares, and what a run leaves of it is
  dropped before the next, with what `Scanf` keeps of its own. None waits for a line: OCaml's toplevels are built
  without JSPI (`--effects=cps`), and whether GHC's runtime bears a system call that is suspended was not tried. An
  OCaml program that calls `close_in stdin` closes it for the later runs of the page too: the runtimes have no way to
  open it again.
- **Scala** keeps its arguments alone, and its description says that there is no standard input (L83).
- **Those that cannot ask say so.** BQN, ClojureScript, Dart, Elpi, Forth, Haskell, Idris 2, JavaScript, Logo, Lua,
  OCaml, OxCaml, PHP, Prolog, R and TypeScript tell at the first read, once, that the program runs without input
  (`withoutInput` in `languages/ended.ts`): a program that got the end of its input in silence looked wrong. Their
  examples name an input text (L15), and `checks.no-input` runs them without. C#, F#, Lean,
  Scheme, Shell, Uiua and LLVM IR's interpreter do not say it, since their engines tell no read; for jq, Clingo,
  MiniZinc and Nix the input is a file, and no program asks for a line.

### L93. The editors answer what their servers know (2026-12-26)

- **What a loaded server offers is wired.** JavaScript (TypeScript's language service) and Python (ty) answer go
  to definition, references, rename, signature help, inlay hints and formatting, Python's by Ruff's formatter.
  A definition in a library opens there: ECMAScript's declaration files, Python's standard library, and
  the types of a site's own packages. A new name that would reach such a file is refused, and so is one that
  the language could not read as a name.
  **Amended 2026-12-26.** The same holds in TypeScript, whose server puts in any text, and in Gleam, whose server refuses
  `a b` but not `case`. JavaScript and TypeScript share the rule (`languages/javascript/names.ts`).
- **Rust has the same but for formatting** (rust-analyzer's own requests): a definition in the standard
  library opens in its sources, which the engine holds already. rust-analyzer formats by calling rustfmt,
  a program of its own that is not in the package, so nothing is offered and the package says so.
- **A type that ty does not know** (`Unknown`) is left out of its hints and of a function's result.
- **The reader's own names have a definition** where the worker knew their place already: Erlang,
  Elixir, PHP, Lua, Shell, Scheme, SQL, Prolog, Ruby (TypeProf), Standard ML, Effekt, OCaml and OxCaml
  (Merlin), Haskell (GHC), C# (Roslyn), F# (its compiler's service) and Typst (its IDE library). The hover of a
  function also shows the comment above it where the text is all that is known of it (Erlang, Elixir,
  PHP, Lua, Shell, Scheme), Elixir's also the `@doc` and the `@spec`. What is ambiguous without scopes has
  no answer: a variable of PHP, a global of Lua that two places set, a parameter of Effekt, a name of
  Scheme or Standard ML that a form around the use binds too. Lua's locals go by their blocks, and
  Elixir's functions by the module and the number of arguments, as Erlang's. No parser was added
  for it; a package that does not know the place does not offer the request.
- **Nix completes the names of nixpkgs' `lib`** and shows their documentation: after `lib.` and
  `lib.strings.`, after the reader's own name for `import <nixpkgs/lib>`, and after `with lib;`. The
  build lists them by evaluating `lib`, with the comment above each definition, or Nix's own text for a
  builtin that `lib` passes on (`library-names.json`, 347 kB, 90 kB compressed). The file comes when an
  expression first names `lib`. An expression that makes a `lib` of its own gets none of them,
  and a name that the text binds, or that every expression has (`map`), keeps nil's answer.
- **Java and Scala complete class names,** with the import that one needs, and what follows a class name:
  `Math.`, `Map.Entry.`, a package in an `import`. Their compilers offer no completion in the browser, so
  the build lists the classes of the library that a program is compiled against, with the public members
  of each (`class-names.json`, 19 kB compressed for Java, 59 kB for Scala; it comes with the first
  request). A name that is not there here is not offered. Nothing is offered after a value (`"a".`):
  that needs its type.
- **ARM, RISC-V and MIPS show the steps of a run** (the output `steps`, the framework's trace, D198): each
  instruction with its statement, the registers, flags and places in the memory that it changed, before
  and after, what it printed, and the line it jumps to. The instructions of one macro or
  pseudo-instruction are told apart, by a number on ARM. The statement is marked in the code. The
  program runs again for it, an instruction at a time, on the input that the last run was given, and
  stops after the 1,000 steps that a trace holds. x86-64 has none: Blink cannot stop after an
  instruction here.
  **Amended 2026-12-29 (L98).** Each step shows the whole state of the machine, and x86-64 has steps too: Blink stops
  after an instruction if it is asked to run one.
- **An error leads to the other places that it names** (2026-12-29; the framework's D267): the first of two declarations, the
  interface that a module does not match, the property that a type comes from. The servers of C, C++, Dart, Gleam, Go,
  TypeScript and Zig name them by themselves; the compilers of Fortran, OCaml and OxCaml do in their messages, whose lines
  about a place are taken out. A place in a header or a library is said with its file and line. Python's ty
  names none through its WebAssembly interface.
- **An error of OCaml and OxCaml reads the same from a run and from the editor** (2026-12-29), so that a page can show the
  two as one. A run's message had the compiler's word "Error:", which the page says itself, the indentation that goes with
  it, and the name of a warning beside its number. The toplevel still gives them; the worker takes them out
  (`languages/ocaml/run.ts`). Where the parsers differ ("Syntax error"), both messages stay.

### L91. The files beside the code are read in more languages (2026-12-26)

A page could give a playground of any language files beside the code. In a language whose workers did not read them the
reader saw the files, and an `import` of one failed.

- **Both, or neither.** A language says `readsFiles` (the framework's D237) once its run and its editor both see
  the files. Of the rest a playground is one file.
- **What is wrong in a file** is one mark in the code, where it names the file, else at its first line. Its message begins with
  the file's name and line (`greet.py:2: …`). The page has no other place for it.
- **Go to definition** leads into a file beside the code in C, C++, Haskell, JavaScript, Python, TypeScript and Zig.
- **A file with the code's own name** (`main.py`, `main.c`, `Main.java`) is not read, at a run or in the editor: the code
  is in its place.
- **Python.** The files are in the program's directory, so `import` and `open` find them, also in a
  page's tests. A file may have the name of a module of the standard library, as in Python (`random.py`):
  the modules of the library loaded while there is one are the program's own, and go with it. What stays loaded, the
  installed packages and the library's compiled modules, is loaded apart from the program: with Python's own modules, and
  without the program's files. So matplotlib works beside a `logging.py`, which it would not in Python, and the next
  program finds it whole. Numpy can be loaded only once, and a new interpreter would end the page's other programs. In a
  session a file that
  changed is written again and the program's modules are imported anew. One that did not change stays as the program
  left it. Wheels that a file imports are installed too. For ty the document's directory is the project's
  root while it has files.
- **JavaScript and TypeScript.** Each file that a program imports is a module of its own, with a blob: URL that is put where
  it is imported. The URL of a module is made from its text, so two files cannot import each other: the run and
  the editor say so and name the circle. `import(…)` asks for the URL as it runs, and may close a circle. It finds a file
  by a name that is written out, not by one that it computes. The editor asks the run's own compiler about circles and
  JSON, once a look at the texts finds one: TypeScript's server says neither, and what is imported as a type alone closes
  no circle. TypeScript checks with `isolatedModules`, as each file is compiled alone.
  The names are a bundler's, as the editor's settings have them, and Node.js's `./greet.ts`. The calls of an error name
  the files. A `.json` file is its value, with `with { type: "json" }` or without. No other file can be read: there is
  no `fetch`.
- **C and C++.** The files are in a directory of their own, which `#include "…"` searches first and `<…>` does not. An
  error in a header is said at the `#include` that leads to it. In C a `.c` file, in C++ a `.cpp`, `.cc` or
  `.cxx` file is compiled and linked at a run; C++ takes no `.c` file. The editor does not compile it, so what is wrong in
  one is said by the run alone. `#embed` finds the files too. A rename of a name that a header declares has an edit in the
  header, so the page refuses it whole: clangd by itself would change the code and not the header. A name that the code
  only declares and a `.c` file defines is renamed in the code alone, and the next run says that nothing defines it. What was
  compiled is kept while no file changes. A program finds the files in its directory, each run as they were written.
- **Java.** javac gets the `.java` files as further sources of the program, so their classes need no import, as in a
  directory. A mistake in one is said where the code names the class that the file is called after. A stack has the last
  part of a file's name alone; of two files with the same one, the package tells which. The other
  files are arguments of the launcher, which writes them into TeaVM's file system before `main`; a file that ends in `.java` is not
  among them.
- **Prolog** stays one file. A program that consults or includes one that is not there now hears so in SWI-Prolog's words.
  Its library for the web looked for the file beside the page and failed on the page's address, which a worker does
  not have. A goal with `:=`, which calls JavaScript in the page, is told that there is none.
- **Haskell.** Each request makes the program's directory anew with the files, and GHC finds their modules there, for a splice
  too. Its errors are told at the import of the module, else at the document's start; warnings are left out. A program
  no longer finds what an earlier one wrote. A literate module (`.lhs`) does not work, as GHC starts a program to read it.
  A page's tests find the modules after their own `Program`, `Tests` and `Test.HUnit`.
  A mistake that ends GHC before it compiles a module (`import 3`, an unknown extension, a circle of modules) comes as text,
  not as JSON, and is marked all the same.
- **One file.** `cp.mkLanguage` (`modules/flake-module.nix`) ends the description of every package that does not say
  `readsFiles` with "A playground is one file.", so the two cannot part. A package's source does not write it.

### L92. A page's tests in more languages, and what a proof rests on (2026-12-26)

- **A skipped test** has the framework's word for it (its D237): the verdict's `skipped`, with the reason its
  author gave. It counts neither as passed nor in the total. Go's `t.Skip`, JavaScript's `skip` and `todo`,
  ExUnit's tag, Minitest's `skip`, `unittest`'s decorators, JUnit's `@Disabled`, plunit's `blocked` and
  `fixme`, and Chibi's `test-skip` give it. Chibi keeps no reason.
  **Amended 2026-12-26.** So do JUnit's `@Disabled` on a class, for each test in it and in the classes inside, and Minitest's
  `it "later"` without a block.
  - **Only the tests' author skips.** Where the reader's program can do it while a test runs, that test has failed:
    `skip` in Minitest or `SkipTest` in Python, raised in the program's file. A program could else take
    a test out of the count. Zig does not say who returned `error.SkipZigTest`, so there each one has failed.
    **Amended 2026-12-26.** In Java a compact program that ended with `@Disabled` skipped the first test, as the tests join
    its file. A document that ends in the middle of a declaration is now compiled alone, so Check says what Run says.
  - **A `describe.skip`** has one verdict, for the group: its tests are not read.
- **More languages with a page's tests** (L67), all with the test tool that the package has already:
  - **ClojureScript: `cljs.test`.** The tests are compiled after the program as a second text. Without an `ns` they
    are in the program's namespace and see all of it, private names too; one with an `ns` requires the
    program's, which the package's compiler took for a missing library before. `is` goes on after a failure, so a verdict
    says all that failed in its `deftest`. An error that no assertion hears of, such as a timer's, ends the check. A name that is
    missing is only a warning of the compiler's: in the tests it is a verdict, once. The compiler tells which tests a form
    defines, so one inside a `let` or a `do` runs too.
  - **Erlang: EUnit**, on both virtual machines. The tests are a module of their own that calls the program's, `main`
    or the name in its `-module`; also functions that it does not export are visible. `-include_lib("eunit/include/eunit.hrl")`
    works on AtomVM too, where there are no files: its text is in a module, as is that of `assert.hrl`. A listener of ours
    (`languages/erlang/beam/playground_eunit.erl`) tells the worker of each test as it ends. Each runs in a process of
    its own, so one that is killed fails alone. A generator's tests share one: EUnit drops those after a killed one, which its verdict says. A test that stops the virtual machine (`halt`) has
    failed, and those after it do not run. EUnit's limit of 5 s for a test is a thousandfold here: the page has one.
  - **Uiua: assertions.** Uiua's own compiler marks the lines of a file that are tests. The program runs first, and
    its names and what it left on the stack are there for them. `uiua test` counts the assertions that hold;
    here each line has a verdict, and one that fails or stops with an error does not end the others. A `⍤⤙≍ expected got`
    that fails says what came. The program's own `test` blocks do not run, as with `uiua run`. The check of the engine's Rust,
    `checks.uiua-tests` before, is `checks.uiua-engine`.
  - **Nix: `lib.runTests`.** The tests' file gives it a set of `{ expr, expected }`, or gives the set itself, and
    imports the reader's text as `./main.nix`. `runTests` names only the tests that fail, and one
    error ends them all. So the worker compares them, by the same rule and in the file's order, and starts Nix again
    after an error. `lib.runTests` hands its set on for the tests' file alone. A test that an
    expression throws is `(builtins.tryEval …).success`; there is no `expectedError` of nix-unit.
- **What a proof rests on.** A tick beside a proof must mean more than that the prover took the text: `sorry` and
  an axiom of the reader's own are taken too. The page names theorems with their statements, in the prover's own
  words and with the gap where the reader's proof goes. Each has a verdict. It fails on a gap, an axiom that
  the page does not allow, or another statement, also through an imported file. The prover says what a proof rests
  on; the text is not searched, but for one option of Rocq's. The axioms of the page's hidden lines are allowed, and those that its tests ask
  the prover about.
  - **Lean.** The tests are `theorem name : statement := sorry`, with the definitions that the statements need; the
    form is that of `leanprover/comparator`. Lean makes a module of the reader's text, and
    `languages/lean/judge.lean` looks at it in processes where nothing of the reader's runs. There are two, one after
    the other, for the page and for the text: a second environment in one process copies Lean's modules, which with
    `import Lean` takes more than the jail's 2 GiB. The kernel checks each
    declaration again (`Environment.replay`), so one that a command put past it is refused. The page's
    text is read on its own, so the reader's notation does not change what it asks. A definition
    in the tests must be the reader's too, as it is written: one that only computes to the same is refused. The helpers that
    Lean makes for it may have other names, which depend on what comes before. Lean's three axioms (`propext`,
    `Classical.choice`, `Quot.sound`) are allowed, and `#print axioms name` in the tests allows those of `name`.
    `native_decide` adds an axiom for each use, so a proof by it fails. A check takes about 2.5 s, and 4.5 s with `import Lean`.
  - **Rocq**, in the browser and on a remote. The tests are `Theorem name : statement. Admitted.`, or a `Parameter`.
    Rocq checks one hidden document: the page's hidden lines, the tests in a module of a name that nobody knows, the
    reader's text in another, and a `Print Assumptions name` for each (`languages/rocq/proofs.ts`). The page's module comes
    first and ends with a module type for each theorem, which the reader's module must have. So the kernel compares the
    statements, and no notation or coercion of the reader's has a part in it.
    The statement may be another one that Rocq computes to the same. Where the two read alike and are not the same, the
    verdict says that the same words mean something else: so too for a function that the page has as a `Parameter`,
    and for a proof under `Set Universe Polymorphism`. A section, module or proof that the reader leaves open
    is closed before that; a theorem in it is then another one, or missing. An inductive type that
    a statement names must be in the hidden lines, since two types of one text are two types; a function
    may be in the tests too. `Print Assumptions name` in the tests allows the axioms of `name`. A proof made while a check of
    Rocq's was off (`Unset Guard Checking`) fails. The one thing searched for in the text is `Universe … Checking`: Rocq 9.1
    does not tell of a proof made without it, nor switches it on again. A text that has these words fails. A check takes about three runs.
  - **Run takes no tests** any more in both: it put them after the reader's text, where they would now collide with it.
  - **The other provers** (L67 has none of them). Abella, Twelf, Rzk and Agda have no command that prints what a proof
    rests on, and a search in the text would miss an imported file and what a notation hides.
- **Assembly and LLVM IR: what the program leaves.** One form serves the five, `name = value` on a line
  (`languages/expectations.ts`), which a teacher writes without a manual: a register by any of its names, the memory
  at a label, `output`, `exit`. The program runs once, to its end and without input, and each line has a verdict.
  - A number may be decimal, `0x…`, `0b…`, a character, or have a point; it is compared in the register's width, and a
    failure is written as the test writes it. A number with a point is compared to the places it has.
    README's "A page's tests" describes the whole form.
  - The numbers at a label fill the room up to the next one, and so have a size; `table:4 = 1, 2` says it where they do
    not. A line that fails only because the size was guessed says which one holds. A text is compared up to its byte 0. Blank space at the end of `output` does not count.
  - A program that does not assemble or that a fault ends has its diagnostic and no verdict. One that runs out of time
    fails the first line. An exit status other than 0 is no fault: `exit` asks for it.
    **Amended 2026-12-26.** A warning is not such a diagnostic: where no error says why the program did not end by
    itself, the first line fails with the words that Run ends with, and the warning stands beside it. In LLVM IR a fault
    that the runtime explains, such as a division by zero, has no verdict either. It was judged as exit status 1.
  - LLVM IR has no register that lasts, so its lines name variables. The program is compiled with an alias for each
    (`playground.place.N`), whose address the module exports; its own names stay internal, apart from the C library's.
  - ASim's `.mverify`, a check in the ARM program itself, stays as it is, a verdict of Run.
- **Not there still:** C#, F#, PHP, Lua, R, Standard ML and Shell. None brings a test tool with it: its people take a library
  (xUnit, PHPUnit, busted, testthat, bats), each one more thing to bundle and keep, as L67 says for its own list.

### L94. A fault is looked for once, where it shows (2026-12-26)

The browser specs asked each language again for what its checks under Node.js had asked: the words of a hover, a
completion, each output, the verdicts of a page's tests. The worker answers these the same everywhere, so three
browsers found no fault that the checks did not. Each test has one place now:

- **The framework** holds what the page does with an answer: marks, tabs, buttons, steps, goals, a chat's items, input
  and Stop.
- **The conformance kit** (`<id>-conformance`) holds a diagnostic, a hover, a completion and what else its options
  name, each example with every output, sessions and cancellation. `wordCompletion` is the one question that looks at
  the manifest's `wordChars`, without which the editor's list closes in the middle of a name such as `fst-lens`.
- **A language's own check** (`<id>-behaviour`, `-input`, `-tests` and others) holds what the kit does not ask.
- **One check for all** holds what the languages share and each could break: `no-input`, and now `long-print`
  (`languages/long-print.check.ts`), which was a step of 47 specs, and `answers` (`languages/answers.check.ts`):
  an output's text, a hover or completion from a second source, and the import that a completion brings, where a
  language has no other check for it.
- **A spec** (`tests/<id>.spec.ts`) holds what a browser decides: the engine starts, runs a program and underlines an
  error, and, where the language has it, a recursion that ends at the browser's stack, memory, threads, exceptions,
  a wait for input, an endless program beside another, and a picture that the browser draws. Three browsers have
  given three answers there.

JavaScript's spec keeps its long print and its tests' verdicts: its programs run in the browser's own engine. Rocq's
steps are asked by `languages/rocq/verify.ts`, and Abella's spec steps through a proof on a page. The logics' outputs,
hints and Undo went from their spec to `logic-behaviour`.

To prove it, the hovers, completions, outputs and failed runs were broken in the built packages: left out, or without
their texts. Of completions also what a choice puts in (the places to go on at in Rust and Typst, Go's import) and the
characters of a name (Koka, Common Lisp, egglog). A check failed each time, or got the question that a spec had asked
alone.

### L95. An archive inside a package stores its files, and the transfer compresses it whole (2026-12-27)

A zip packs its files one by one, and nothing makes it much smaller afterwards. Stored in the zip and compressed
as a whole, files that resemble each other share what they have in common. Rocq's archive and Scala's class path
were already built so (L30). Now these are too:

| File | Before | After | Unpacked in memory |
|---|---|---|---|
| Python's standard library, `python_stdlib.zip` | 2.55 MB | 2.21 MB | 9.7 MB, 7.1 more |
| the stubs in ty's module, `ty_wasm_bg.wasm` | 5.54 MB | 5.00 MB | 27.1 MB, 4.1 more |
| the IR a Scala program is linked with | 6.19 MB | 4.37 MB | 16.7 MB, 9.5 more |
| the IR of Scala's compiler (lazy) | 23.0 MB | 15.4 MB | 57.2 MB, 34 more |

ty's module is as a host sends it that compresses with brotli; under gzip it goes from 8.1 to 7.8 MB. The others are
gzip, as the package stores them. A first run of Python downloads 5.2 MB for 5.6, one of Scala 18.4 for 20.2, and
Python's editor 5.1 for 5.6.

- **How.** Python's library by `zipfile` (`modules/languages/_stored-zip.py`). ty by leaving out the Cargo feature
  `deflate`: its build script then stores the stubs. Scala's archives by `zip -0`, as its jars.
- **Time and memory** (Chromium on a desktop, 50 Mbit/s). Python's first run takes 2.1 to 2.2 s, 2.2 to 2.3 before,
  and the browser holds 566 MB for 533. Scala's takes 10.5 to 10.7 s, 10.9 to 12.4 before, and the browser holds
  1.01 GB for 1.11. On a processor about four times slower Scala's first run takes 21.0 s for 22.0 and Python's
  5.0 s as before, and the browser holds up to 40 MB more, in both. A second visit takes as
  long as before, by the accuracy of these measurements (0.2 s for Python, over 1 s for Scala).
- **The rule.** A file is stored so where that saves at least 5 % of what the first run or the editor downloads,
  and the engine does not hold much more for it.
- **Not R.** Its packages' code lies in databases that compress each object. Unpacked, `base.data` is 10.6 MB for
  12.7, a ninth of the first run. But it is 65 MB for 19 in each worker, and R keeps a copy of a
  database under 10 MB in its own memory: the browser held 60 to 270 MB more, of about 0.7 to 1 GB. The first run
  took about as long as before at 50 Mbit/s, and 86 s for 97 at 1.6 Mbit/s on a slow processor (one run).
- **Not worth it:** a site's Python wheels (4 % of theirs, and Pyodide's lock names their hashes), Java's class library (1 %),
  what Typst's module has compressed (1 %), SWI-Prolog's boot file. Agda's library, which is lazy, would be larger:
  its interfaces are zstd, which finds more than gzip does.

**Amended 2026-12-27: brotli instead of gzip.** The packages store large files with brotli where every variant is
WebAssembly (the framework's D19), so the gzip figures above are from before. Python's library is now 1.59 MB, and Scala's
two archives are 3.14 and 10.84 MB. What a page downloads, with the later part after the plus sign: Haskell 36 MB for 53, Go 27.3 + 13.5 for
31.4 + 22.0, C++ 21.3 + 17.1 for 21.9 + 22.6, Scala 13.2 + 10.9 for 18.4 + 15.4, Rocq 10.2 + 17.0 for 14.2 + 24.7,
Idris 2 7.0 for 10.8, Elixir 3.8 for 4.8. The rule stands: brotli too finds more in an archive that stores its files.

### L96. A template starts a site that is built with Nix (2026-12-28)

`nix flake init -t github:paidia-dev/languages` writes a small site: a flake, a page with two playgrounds, a README
(`templates/site/`). `nix run` serves it, `nix flake check` checks it as its host does, and `nix build` is what one publishes.
Before, a user put a flake together from `docs/nix.md` and copied the playgrounds into the site by hand, so that no check
saw the whole.

- **Here, not in the framework,** whose template is for a language of one's own (its D32). A site needs languages, and
  the framework names none.
- **Plain pages, no site generator.** They need nothing but Nix, and the parts around them stay the same for any generator:
  its output takes the place of `./pages`. The template's README shows it for Hugo.
- **Only languages as they are,** so the first `nix run` downloads all of them on each of the three systems (L97). The site's
  own module stands beside the code of a playground.
- **The policy stands in the page,** as a `<meta>` element, because that works on every host, also one that sends no headers.
- **0BSD,** as the framework's templates: what people copy should ask nothing of them. The rest stays MIT OR Apache-2.0.
- **`checks.site-template` builds it from its own flake,** with this repository as the input `languages`, runs its checks and
  starts its server. It needs no network and compiles no language.

### L97. A site takes the finished package on every machine, whatever its nixpkgs (2026-12-28)

The binary cache holds what one `x86_64-linux` machine built (L7). A site on a Mac or on ARM asked for the packages of
its own system, and one with a nixpkgs of its own for others again. Neither was in the cache: such a Mac had 624
derivations to build for Python, Haskell, OCaml and R, compilers included. Yet a package is JavaScript, WebAssembly and
data, names nothing of the store (L6), and is the same for every reader.

- **The site's module takes `packages.x86_64-linux.<id>` of this flake,** built with this flake's nixpkgs, for a language
  to which the site gives no argument. With an `id`, `name` or `aliases` of the site's it is that package renamed. The Mac
  above now has ten small derivations left, those of the page's own scripts. On `x86_64-linux` with this flake's
  nixpkgs the derivation is the one from before, so the cache holds nothing more.
- **With libraries or another argument** the package is built on the site's machine, as before. That is tried on
  `x86_64-linux` alone, which `docs/nix.md` says.
- **The price:** a machine of another system without the cache gets an error that asks for an `x86_64-linux` builder,
  where it would have built compilers for hours, which nobody had tried.
- **Not `packages.<system>.<id>`,** which stays what it says: that system's build. `engines.<id>` does too.
- **Not `lean` and `rocq-server`,** which are not in the cache. **Not `oxcaml` on another system:** evaluating its
  package runs opam's solver, as a derivation of `x86_64-linux`. It is the one package of which that holds.
- **Held by `checks.site-packages`,** which evaluates a site on each system.

### L98. A step of an assembly program shows the whole machine (2026-12-29)

A step of L93 was a table of what the instruction changed. To see the stack at the tenth step a reader had to add up
the nine before it, though the registers and the stack at one moment are what courses in assembly draw. The framework
has a kind for that now, the state of a program (its D256). `languages/steps.ts` makes it for the five packages, and
each package tells it the registers and what lies in the memory.

- **Registers:** all of them, and the flags that are set. `zero` is left out, as it cannot change. The registers for
  floating-point numbers and vectors are there if the run uses them.
- **The stack:** from the stack pointer to where the stack began, in words. At most 16 are shown, and 64 compared with the
  step before, so that a place that comes back into view after a return is not told as new. `argc` and `argv` are not
  shown: they stood there before the program began.
- **The memory:** the last 16 places outside the stack that the program wrote. A place that this step wrote says what it
  was, also if that is the same.
- **A group is there in every step or in none.** Which groups a run uses is known only at its end, so the steps are
  finished then. Nothing on the page moves when a group gets its first value.
- **Numbers are decimal, addresses hexadecimal** with their label. The place that a return address leads to is marked in the
  code. On RISC-V, MIPS and x86-64 a number is an address if it lies in the program's code, data or stack. ASim's memory
  starts at 0, where 12 may be a count or an instruction, so on ARM the steps follow the addresses from where they
  are made (`adr`, `bl`, `ldr x0, =label`, `.quad label`) through copies, sums, loads and stores.
- **x86-64 has steps.** `go(1)` of `languages/x86-64/blink.c` runs one instruction, and a few lines there keep where it
  wrote, since the map of all that was written does not tell a place that is written again. A repeated string instruction
  is one step, though it runs in parts. What calls `main` has none.
- **A vector is shown as the numbers that the last instruction made of it,** by its name: `addsd` one double, `paddd` whole
  numbers of 4 bytes. After a copy from memory (`movdqa`) nothing tells, and it is shown in hexadecimal.
- **What `read` gives is bytes** on x86-64, also in the output Memory: 4 bytes of input were shown as one number.
- **An older page,** which does not list the kind, gets what changed as lines of text.

**Amended 2026-12-29 (L117).** The data at a label is a row of numbers, and a place for each number is what is left. A
vector is split after a copy from memory too. Of the flags of x86-64 four are shown, and the others where the program
uses them.

### L99. Chess: a game or a position as a board (2026-12-29)

The package `chess` takes PGN, one game or several, or a position in FEN. It is no programming language, and that is
part of its use: an output that follows the cursor, a trace and a table show a text of any kind.

- **chess.js decides every question about the rules:** which moves are legal, what a move is called, check, mate and
  draws. It is under BSD-2-Clause, is maintained, and has types. The package has no rule of its own, so an illegal move is
  told by the plain fact, "No black knight can go to f3.", and not by which piece stands in the way.
- **doken cuts the text into tokens** (MIT). chess.js's own PGN reader gives no places and stops at the first
  error; so do the parsers `@mliebelt/pgn-parser`, `@echecs/pgn` and `chess-moments`, which give a place
  for an error at most. The editor needs the place of each move, and an error should not hide what follows it.
- **The board is a drawing of the package's own.** The boards that others maintain need a page's DOM, which a
  worker has not. The pieces are Colin M.L. Burnett's, under BSD-3-Clause, one of the licences he gives them.
- **About 700 lines are ours,** without the grammar and the checks: variations, comments and errors (`game.ts`), the words
  (`words.ts`), the drawing (`board.ts`) and the worker.
- **One worker** answers the editor and the outputs. Both read the same text, and no text can keep it busy without an end.
- **Position is asked for by Run too,** with the cursor where it stands. An editor that nobody has touched has it at the
  very start, and a page whose results are made at its build has none. There Position shows the end of the
  first game, since the board before the first move says nothing.
- **Colour is never the only sign.** The square a piece left has a broken frame and the one it stands on a whole
  one; a check has `+` or `#` beside the king; a captured piece stands small in the corner. The alternative text names
  every piece with its square.
- **After an illegal move its line ends,** as no position follows from it. The other variations and games are read on.
- **The numbers of the moves are text, and may be left out.** The editor then shows them as inlay hints, by the position,
  and a wrong one has a fix. They are not written into the text, which is the reader's. The editor has no numbers beside
  its lines (`editor.lineNumbers` in the manifest): next to `1. e4` they read as numbers of moves.
- **Left out:** Chess960, which chess.js does not know; an engine and any judgement of a move; formatting; signs that are
  neither `$` numbers nor made of `!` and `?`.
- **Sizes.** 0.06 MB to download, 0.4 MB as an npm package. Each step of a game holds its own drawing, 12 kB with all the
  pieces, so at least 330 half-moves fit into what the framework takes for a trace. A longer game ends there with a
  note. Moves lists the first 1,000 and says so, and Position has all of them.

### L100. The board game Go: a notation that becomes a drawing (2026-12-29)

`go-game` takes a game in SGF, or a diagram in the notation of Sensei's Library (`$$`), and draws it on a board. No
program runs. The package shows what a playground can do for a notation: the picture follows the cursor, a trace
steps through the game, and a mistake is underlined with its reason. The id is not `go`, which is the programming
language.

- **What is not ours.** The rules (captures, ko, suicide, handicap points) come from @sabaki/go-board 1.5.0, SGF
  from @sabaki/sgf 3.6.0 with its tokenizer doken 1.0.2, and diagrams from slf-parser 0.1.0. All are MIT. The Nix
  module fetches them by hash, so that the npm lock stays as it is. What they lack is left out: superko, scoring,
  and a game to play.
- **What is ours** finds places, puts moves into words and draws, in about 800 lines with the build and the
  packages' types. No parser of SGF was found that gives places. So the worker reads the tokenizer's stream, keeps
  each token's place, says which bracket has no partner, and gives the parser the number of a value in place of the
  value.
- **The drawing is ours too.** @0disoft/banora 3.19 (MIT) draws a board as SVG without a DOM, but at 340 pixels its
  coordinates are 4 to 6 pixels high, and it shows no part of a board with open sides, which most diagrams are. The
  others are drawn on a canvas or in a DOM, or are under a copyleft licence.
- **An occupied point, a ko and a point off the board are errors, suicide and two moves in a row warnings.** New
  Zealand's rules allow suicide, and SGF two moves of one player in a row. In a diagram the latter is no doubt,
  since a number may be missing. SGF's `KO` property, which says that the move stands, takes the doubt away.
- **A mistake stops nothing.** A forbidden move is played all the same, as in SGF's own words, and the rest of the
  game is read. Only a sign that SGF has not, a bracket without an end, or variations more than 1,000 deep in each
  other end the reading; the board up to there is shown.
- **In a diagram the header's colour has the first move,** as on Sensei's Library, also where that move has an even
  number (`$$Wm20`). slf-parser goes by the number and would give it to Black, so the colour is ours.
- **Position is drawn on Run and as the reader types,** and follows the cursor. A cursor outside of a game shows
  the end of its main line, so that a page opens on a board and not on an empty one.
- **Below a board stands what it does not show:** the move's number, what was taken, the comment. Whose turn it is follows
  from the ring on the last stone, so it is said only at a start, on a position that was set up, and where one colour
  moves twice. The picture's name says it always, for whoever does not see the ring. SGF's `PL` tells the turn, else the
  move that follows. The board in letters is the `text` of each drawing, which a screen reader reads from the framework's
  version after 1.2.0 on (its D185).
- **Points in words** are those that players use (Q16, without the letter I), and the table has SGF's own (`pd`)
  beside them. Moves have numbers on the stones where a game begins with white stones on the board, as problems do.
- **A diagram with an open side** is played on a board one line larger there, so that a chain at the edge of the
  picture keeps its liberty.
- **Size.** 0.05 MB (brotli), 0.3 MB on disk. A game of 300 moves is a trace of under 2 MB. Moves lists the first 1,000.

### L101. GitHub Actions: a workflow explained, not run (2026-12-29)

The package `github-actions` shows what a workflow says: its jobs in their order, when it starts, and what its expressions
give. Nothing runs, as a job needs a machine, and the description, the entry in `languages.md` and the first output all
say so.

- **GitHub's own tools do the work** (MIT): `@actions/languageserver` with `@actions/languageservice`,
  `@actions/workflow-parser` and `@actions/expressions`, which are also behind its extension for VS Code. The parser gives
  each part's place and the schema's words for each event; `cronstrue`, which it brings, reads a `cron` line.
- **The language server is unmodified.** `lsp.ts` passes messages between its port and the page. It asks GitHub only when a
  page gives it a token, and it gets none. Its client for GitHub's API is left out of the bundle (`offline.ts`), so a call
  would fail at once.
- **An expression has a value only where the workflow and the named event say it.** GitHub's evaluator computes in contexts
  that hold nothing else, and a missing name ends it with "depends on `secrets.TOKEN`". An empty text in its place, which is
  what GitHub's evaluator gives, would read as a fact.
- **Two parameters, `event` and `ref`,** and nothing that a page has to set: without them it is the first event, on the
  first branch that its filters name, or on `main`, or on a tag where the push names only tags. So one workflow shows a job
  skipped for a pull request and run for a push.
- **About 500 lines are ours,** without the checks and the types of the libraries. The parser of workflows ends where its
  model does, so the graph, the value of a job's `if` with the jobs before it, and the event's contexts are here.
- **Two workers,** as a page without an editor needs only the outputs (0.1 of 0.3 MB).
- **Left out, as GitHub's packages do not have it:** whether a pattern of a filter fits a branch or a path, the combinations
  of a matrix, the next times of a `cron` line.
- **Left out by choice:** the files of actions (`action.yml`), which the server tells by their name, while a playground has
  one text of one kind; and `act`, which runs workflows, but in Docker.

### L102. MessageFormat 2: a message in every form (2026-12-29)

The package `messageformat` formats one message of Unicode's MessageFormat 2 for a language and for values, and shows all
its plural forms at once, so that a translator sees the form that is missing.

- **The library `messageformat` does the work** (Apache-2.0). It is also a stand-in for the proposed
  `Intl.MessageFormat`. It reads a message with its mistakes and their places, checks it, formats it to parts, and writes it
  out in one layout. Numbers, dates and plural rules are the browser's `Intl`, so no data of languages is shipped.
- **The library is only asked, never imitated.** Which variant a value takes is found by formatting the message with each
  text replaced by its number, and a plural form by a message whose keys are the six forms.
- **The language and the values are the arguments.** An example, a fence and an element can each set them, and a parameter
  only a page's script. The number is a parameter too, since a reader tries many.
- **The library's marks for the direction around each value are switched off,** as a playground shows an invisible character
  as a box, so that nothing hides in a text.
- **A test compares the text that comes out,** so a reader may write the message in any way.
- **About 690 lines are ours,** without the checks and the library's types. A fifth is words: the mistakes in whole
  sentences, and the functions with their options, for hover and completion. A check formats a message with each of them, so
  a new version of the library that drops one is noticed.
- **Left out:** functions of a program's own; MessageFormat 1 (ICU), another syntax; files with many messages, whose format
  is not settled; `select=plural`, which the library fails on and which means the same as no `select`.

### L103. Formulas: LaTeX, drawn, in words and in Braille (2026-12-29)

The package `latex-math` takes formulas in LaTeX and shows each drawn, as a screen reader says it, and in Braille. Its
name leaves `latex` to a package for documents; `tex-math` is its alias.

- **Temml turns LaTeX into MathML** (MIT) that is made for a browser to draw. KaTeX and MathJax write MathML too, but draw with
  HTML and fonts of their own. The framework's formula (its D194) takes no colours, sizes and lines, so a diagnostic says at
  each command for one that the drawing is without it.
- **Speech Rule Engine reads it** (Apache-2.0), in 13 languages. Its version is the candidate for 5.0 that npm names as
  the latest one. The rules of a language are a file of their own, which the page fetches when a formula is first
  read in it.
- **One first view for all three,** a group: the same formula drawn, said and in Braille is what the package is for.
- **In words has an item for each formula,** with its words and nothing else, and commas where a voice pauses. So it can become
  sound without a change here, once the framework has a voice.
- **Braille is Nemeth alone.** The engine leaves out a sign that it has no cells for, and says nothing of it. The worker
  asks for each sign by itself and names the missing ones instead of a wrong formula. The engine's UEB is left out:
  it writes ‖x‖ as |x|, ⟺ as ⟹, and a matrix without its rows. MathCAT (MIT, in Rust), which
  screen readers use, writes UEB too, but has no build for a browser on npm.
- **Each reading says its language** (the framework's `lang`), so that a screen reader takes the right voice for it. Braille has none: no
  tag stands for Nemeth's cells.
- **Tests compare how a formula is read,** in MathSpeak, and its Nemeth without the spaces, which tells round brackets from
  square ones. Neither depends on how the LaTeX is written.
- **Errors are Temml's, at its place,** with its words replaced by plain ones for the common mistakes. For a brace or an
  environment that stays open Temml points at the end of the text, and the worker at what is open.
- **About 470 lines are ours,** without the grammar and the checks.
- **Left out:** links between a part of the drawing and its LaTeX, as Temml's MathML has no places; Temml's commands of the
  LaTeX package `physics`, whose names readers define themselves; formatting.
- **Sizes.** 0.28 MB to download, 5.5 MB as an npm package.

### L104. Molecules: SMILES on RDKit (2026-12-29)

The package `smiles` takes a `.smi` text, a molecule on each line, and shows its structural formulas and what follows from
them.

- **RDKit does the chemistry,** by MinimalLib, the WebAssembly build that the RDKit project itself puts on npm
  (`@rdkit/rdkit`, BSD-3-Clause): reading, drawing, groups, numbers, canonical SMILES and InChIKey.
  Indigo (Apache-2.0) would do too, but its npm package is six times as large; SmilesDrawer (MIT) only draws.
- **It is taken as it is,** without a build here. Its npm package has no text of the licences of what it links, so the
  module fetches each from its project, at the version that RDKit's own build names. Eigen's asks for the source, which
  `eigen.SOURCE.txt` names.
- **RDKit numbers the atoms in the order of the text,** so an expression that finds them gives each its characters. The
  drawing, the hover and the errors about an atom rest on that. RDKit gives the place of a mistake only for syntax, and an
  atom's number for a wrong valence. For a ring that stays open it gives none: the worker pairs the numbers itself.
- **The drawing is RDKit's, in the page's colours.** RDKit is asked to mark every atom, and the marks that are not wanted
  are taken out again. The marks also say where each atom is, so the atoms are areas that lead to the text (the framework's
  D268). A group has a band. The group and the atom at the cursor stand in words below too.
- **`# find:` in a comment** marks a group. A comment is what other readers of `.smi` files skip, and an option of the
  output could not hold a pattern that the author writes.
- **Tests compare canonical SMILES,** so every way to write the right molecule passes. A wrong answer hears how near it is:
  the formula, or all but the arrangement in space. It does not hear the answer.
- **About 730 lines are ours,** without the grammar and the checks: the reading and the words of each mistake (`read.ts`),
  the drawing's colours and marks (`draw.ts`), a page's tests (`tests.ts`), RDKit's interface (`rdkit.ts`) and the worker.
- **Left out:** reactions, whose drawings RDKit makes with parts of different sizes; shapes in three dimensions, which
  need a canvas; formatting, as the canonical SMILES in Properties would throw away how the reader wrote it.
- **A molecule has at most 500 atoms.** RDKit goes through one by recursion, and its stack is small. It cannot write the
  canonical SMILES of 640 atoms in a row, nor read 1,000, and after such a failure every other text fails too, until the page
  is loaded again. So the atoms are counted before RDKit gets them. One bound for all outputs is one rule for the reader, though
  a drawing alone would go somewhat further. Insulin has about 400 atoms, without its hydrogens. (2026-12-29)
- **Sizes.** 1.8 MB to download, 8.1 MB as an npm package. A molecule is drawn in some milliseconds, one of 500 atoms in a
  quarter of a second. `timeoutMs` is 10 s for the drawing and the table, as a phone may need more than the 2 s that an output
  has by default after a change.

### L105. OpenQASM and Q#: Microsoft's Quantum Development Kit, whole (2026-12-29)

Two packages of one source, `languages/qdk/`, on the npm package `qsharp-lang`, Microsoft's own WebAssembly build of its
compiler, simulator, debugger and language service (MIT). The two languages differ in the grammar, the examples and the way
an exercise is tested.

- **Why this kit.** It has all that a playground asks, in one module of 1.6 MB compressed, and it takes both languages.
- **The page's worker loads the module, not the package.** The package's own entry starts a worker of its own and is made
  for a bundler. The glue under it (`lib/web/qsc_wasm.js`) is bundled as a function, so that each output has an instance of
  its own.
- **A seed by way of the browser's random numbers.** The kit takes none, but asks the browser for 32 bytes, once in an
  instance. The glue sees a `crypto` that gives the seed. So a page shows the same histogram each time, and one that is
  built ahead shows what a run does.
- **The shots, the noise and the seed are parameters** (the framework's D255) with bounds: a lesson asks for 500 shots
  or 3 % of noise, which no short list of choices has. The noise is in percent. The seed 0 gives new random numbers each
  time, so one field says both. Its title has "random numbers" for a reader who has never met a seed.
- **The circuit is Microsoft's drawing,** and each gate in it leads to its statement (the framework's D268): the kit
  says where a gate comes from, and its box is around the lines and circles that are drawn for it. The drawing writes
  elements of a page. A stand-in of 50 lines for the few methods it uses gives the SVG as text, and its sheet gets the
  page's colours. The circuit is that of the program as a machine would run it, with both sides of a measurement;
  where no machine can, that of one run, and the output says so. The empty room above and below it is cut off.
- **The gates in words are the drawing's `text`** and the names of its places, each with its qubits and what controls it.
  They only repeat the drawing, so they are not printed; a screen reader reads them from the framework's version after
  1.2.0 on (its D185). With closed boxes the drawing hides gates, and there a table has all of them.
- **Steps are the debugger's,** at the places where a statement begins. A step's state is that at the next stop. An empty
  statement goes after an OpenQASM program, which would give its qubits back with the last one.
- **A quantum state is the framework's kind for a state** (its D256), in a step and where a Q# program dumps one: the
  amplitudes, the chances and the program's variables, each a group. A step marks what the statement changed, with the value
  before. Bars show chances alone, so a gate that turns a sign, as the mark in Grover's search does, would seem to do
  nothing; here the amplitude is marked and its chance is not. Up to three qubits all basis states are shown, so that nothing
  moves from step to step; of more qubits those that are not zero, the 16 most likely.
- **The results are bars, drawn here** (`languages/chart.ts`). The framework has no kind for them.
- **Runs until the time is short.** One run, then nine times as many, and so on, while the next lot fits into 12 of the 30
  seconds. A state of 18 entangled qubits takes 0.3 seconds a run, one of 20 takes two.
- **The grammars are those of Microsoft's extension for VS Code.** Two patterns of Q#'s call themselves; they are written
  another way, for type arguments three deep, so that a page loads the compiled grammar (L73).
- **An exercise in Q# has `@Test()` operations,** as the kit's own test runner takes them. In OpenQASM, which has no
  tests, it has a program: the two quantum states before the first measurement are compared, but for a global phase. The
  kit's `check_exercise_solution` was not taken: it asks for an operation with a fixed name, as Microsoft's own
  course has them, and answers yes or no.
- **About 830 lines are ours,** without the checks, comments and types, for both packages: the kit's drawing, debugger,
  simulator and language service each have an interface of their own.
- **Left out:** resource estimates; layouts for machines of neutral atoms; projects of several files; a value for an
  OpenQASM `input`; steps that follow the editor's cursor.
- **Sizes.** 1.8 MB to download and 8 MB as an npm package, each.

### L106. Ink: a story that the reader plays (2026-12-29)

The package `ink` takes a branching story in ink, inkle's language. `inkle` is a second name of it, after the studio.

- **inkjs does the work:** compiler and engine in one library of 0.06 MB (MIT), ported from inkle's own and with the same
  features. It gives the tree of a story with exact places, and the place of each piece of text that it tells. The grammar is
  inkle's own for TextMate (MIT), turned from a property list into JSON.
- **The choices are buttons of the last line** (`actions`, `playground/action`). A button holds the whole way to where it
  leads: the choices taken and the seed of chance. The worker plays the story from its start each time, which takes some
  milliseconds. So a button works after the worker was started again, a step back is a play without the last choice, and
  nothing in the worker can disagree with what the page shows.
- **Run always draws the same.** An author sees what the readers will see, and a page that is built ahead fits its first run.
  Start again draws anew.
- **A turn has limits:** 500 lines, and 1.5 seconds for one line, since a story can go in a circle without a choice. inkjs
  can stop in the middle of a line, but cannot be set back from there, so the story is compiled again after that.
- **An error has a line and no column in inkjs.** The diagnostic underlines what the message quotes, if the line has that
  once, and else the line.
- **The variables stand below the story,** in the same output, because a button changes only the output that it is in.
- **The map has no words on its arrows.** With the text of the choices it was too wide for a phone. An arrow whose target is
  a variable is left out.
- **Left out:** tests of an exercise, which would need a notation of our own for a play and its outcome; a story's JSON for a
  game; functions from outside; and any meaning of a tag, which each game gives its own.

### L107. English prose: a text and what Harper finds in it (2026-12-29)

The package `english` takes a text in English. It is named after its language, as every package is; `harper` and `prose` are its
other names. The checker is Harper (Automattic, Apache-2.0), a grammar checker in Rust that runs offline.

- **Harper's own crate for the browser, `harper-wasm`, compiled here** from the release's source, not the build that npm has
  (`harper.js`). That one brings models that tell a word's part of speech and the noun phrases of a sentence. They were
  trained on the corpus UD_English-GUM, of which some texts are under CC BY-NC-SA 4.0. The project calls everything Apache-2.0,
  and has not answered the question whether the models are
  ([issue 4468](https://github.com/Automattic/harper/issues/4468)). That licence is not among those allowed here, so the
  models stay out.
- **A stand-in for the crate that has them** (`_english/brill.rs`, 10 lines of code) says that nothing is known of a sentence. Harper then
  takes the part of speech from its dictionary, where that has one alone. On five short texts `harper.js` 3.2.0
  finds 17 things, and this build 13. It misses "it's" for "its", "its" for "it's", "there" for "their" and one "to" for "too".
- **The dictionary** began as SCOWL: 97 % of the words of hunspell's American dictionary, which is made from SCOWL, are in it.
  Harper's repository does not say so, so the package carries SCOWL's notice (`harper.SCOWL.txt`, HPND).
- **Left out by Harper's own features:** the thesaurus (3.8 MB compressed), the ranking of suggestions by the words around, and
  Typst. The module has 8.2 MB, 1.6 MB to download; that of `harper.js` has 20.3 MB, about 8 MB to download.
- **A finding is a warning, or a remark where it is a matter of style,** never an error: the text is still a text. So the
  outputs end with `ok`.
- **The dialect** is an option of Corrections alone. The editor and Corrected take it from there (the framework's
  `readsSettings`), since an option on both tabs would show two choices where one holds.
- **An exercise** has the author's text as its tests. What Harper finds in that is left out of the count, as it may be a name.
  The words are compared so that an empty text does not pass.
- **One worker** for the editor and the outputs, as Harper takes some 160 MB of memory.
- **`timeoutMs` is 10 s.** Harper builds its rules at the first text in each dialect, which takes 0.5 to 1 s here. On a phone
  that may pass the 2 s that an output has by default after a change, and the worker would begin again from nothing. Later answers
  take some milliseconds. (2026-12-29)
- **Left out:** a dictionary of the site's own, rules to switch off, and rules in Harper's own notation (Weirpacks).

### L108. SPARQL: queries over a graph beside them (2026-12-29)

The package `sparql` answers a query over data in Turtle and the other forms of RDF. Oxigraph loads and answers, and the
language server qlue-ls has the editor. Both are taken from npm as they are.

- **The server's endpoint is Oxigraph.** qlue-ls knows no data itself: it asks an endpoint on the network which names fit
  a place. In the worker the one address that it asks is answered by a second Oxigraph over the page's data, so the
  server runs unmodified, completes the names of the page's own graph, and no request leaves the frame.
- **Two workers,** as a query can run long and the editor must not wait for it. The module of Oxigraph is fetched once.
- **A built-in graph** of logicians, since a query alone would have nothing to ask. A data file of the page replaces it.
- **An update shows what it changed** and is forgotten after the run. Each run begins with the same data, so
  what a page shows does not hang on what was run before.
- **Exercises compare answers, not queries:** those of the author's query and the reader's, in any order unless the
  author's has `ORDER BY`. Updates after it change the data, and both are asked again: a table of constants fails
  there.
- **Oxigraph's syntax errors** list every token that could follow. Only a whole sentence among them is kept; else the
  message says where the query stops being readable, and qlue-ls says more in the editor. Oxigraph reads the letters of a
  keyword before it compares them, so its place lies behind them: `problem` in `run.ts` counts back.
- **A query with too many answers** ends Oxigraph's module, as its memory is full. The reader is told what to do, and
  the worker then fails on purpose, so that the host starts a new one.
- **Some 670 lines are ours** with their comments, without the checks: the data and their drawing (`data.ts`), the
  outputs and the tests (`run.ts`) and the server's surroundings (`lsp.ts`). Oxigraph writes Turtle without prefixes,
  so 25 lines write it here.
- **Left out:** endpoints, `SERVICE` and `LOAD`, which need a network; reasoning, which Oxigraph has none of; qlue-ls's
  action "Add rdfs:label", whose edit is broken.

### L109. Cedar: policies tried on requests (2026-12-29)

The package `cedar` takes policies, and says for a table of requests what they allow, which policy decided, and what a
schema finds in them. Cedar does all of it: its authorizer, its validator, its formatter and its language server.

- **A build of our own of Cedar's source,** not the npm package `@cedar-policy/cedar-wasm`, which has no hover, no
  completion and no fixes. Cedar's language server has them in functions that any program may call, but no build for a
  browser. A crate of 40 lines gives out both, as a member of Cedar's workspace. It downloads 5 % more than npm's.
- **The forms are Cedar's own:** the files and the tests are those of its command line, so what a reader learns
  here works there. One thing is added: `requests.json` can have a list of requests.
- **A world to begin with:** policies alone decide nothing, so without files there is a small site for photos. A page's own
  schema or entities replace all of it, as half of one world does not fit the other.
- **Why a row is denied is told in full:** a policy that fails for a request, say at a missing attribute, does not
  count for Cedar. The table says so, since it is what a beginner overlooks.
- **Nesting:** Cedar's parser calls itself for each parenthesis. The module has 16 MB of stack, and a text that needs more
  gets a message and a new instance.
- **Some 550 lines are ours** with their comments, without the checks: the outputs (`worker.ts`), the files
  (`world.ts`) and the module's start and types (`engine.ts`).
- **Left out:** templates and their links; schemas in JSON; Cedar's symbolic analysis, which needs an SMT solver.

### L110. Graphviz: a graph drawn by Graphviz itself (2026-12-29)

The package `dot` takes a graph in the DOT language. Its alias `graphviz` is the name that people look for; the id is
that of the language, which other tools read too.

- **Graphviz draws, and nothing here lays out or draws anything.** @viz-js/viz 3.32.0 is Graphviz 16.1.3 built with
  Emscripten, one file with the WebAssembly inside. A small graph takes a millisecond, so the drawing follows the typing.
- **dot-language-support 6.0.0 answers the editor.** Its errors have places and better words than Graphviz's "syntax error in
  line 1 near". What Graphviz says as it draws names no place, so `graphviz.ts` underlines the first place in
  the text that has the word the message speaks of. About 320 lines are ours.
- **One output, with the layout as an option.** Graphviz's other formats (its positions as numbers) repeat the drawing in a
  form that few read, so they have no tab. The editor asks the layout that the reader chose (the framework's D265), as each
  has errors of its own.
- **Colours.** Graphviz writes black, white and the light grey of `style=filled` for a graph that names no colour. Those become
  the page's text and background. Any other colour was chosen for white paper, so such a graph keeps it, on white, also on a dark page.
- **The drawing and the text lead to each other** (the framework's D268). The boxes come from Graphviz itself, in the output
  `json0`; the places of a node are its own statements first, then its edges. A cluster has the place of its name only,
  so that a cursor in one of its nodes marks that node alone. A drawing that lies on its side (`rotate=90`) has no such parts.
  A `tooltip` in the text is part of what its node is called there and in the words of the drawing.
- **Licences.** Graphviz is EPL-2.0 and unmodified. Its files name other licences for some parts, all in the package's
  notices. The text beside ColorBrewer's colour schemes is an older one of their authors, who now give them under Apache-2.0.
- **Left out:** images from files, several graphs in one text, formatting (no maintained formatter was found).
- **Size.** 0.47 MB (brotli), 1.9 MB on disk.

### L111. D2: a diagram drawn by D2 itself (2026-12-29)

The package `d2` takes the language D2, in the WebAssembly that D2's authors publish.

- **D2 does all:** it reads, checks, formats, lays out and draws. `@d2lang/d2` 0.5.1 is D2 0.12.1, compiled by its authors with
  TinyGo. Its functions take and give JSON. Its JavaScript starts a worker of its own, so ours calls the WebAssembly without it. A small
  diagram takes 10 to 40 milliseconds, so the drawing follows the typing. About 380 lines are ours.
- **The three layouts are an option.** The first, dagre, is D2's default and is not passed on, so that a text can choose with
  `layout-engine`. All three are free software now, TALA too.
- **Boards are the steps of a trace,** in D2's own order. D2 could animate them, but then the reader could not stop at one.
- **Colours.** The drawing's style sheet has the colours of D2's first theme, which become the page's. A
  diagram with a colour or a theme of its own keeps D2's, on D2's white. D2's own dark theme follows the system, not the page.
- **The drawing and the text lead to each other** (the framework's D268). The boxes are those of D2's layout, the places come from
  its syntax tree. A step that takes shapes over from the one before leads to where they were first written.
  A `tooltip` in the text is part of what its shape is called there and in the words of the drawing. The sign that D2
  draws for it does nothing, since a picture in a page answers no pointer.
- **Licences.** D2 and TALA are MPL-2.0, ELK is EPL-2.0. The notices in the npm package leave out the Go modules, so `d2-notices`
  asks Go which ones are linked and gathers their texts.
- **Left out:** D2's drawing in characters, which loses Markdown, formulas and code; renaming a shape and hover, for which D2
  has nothing here.
- **Size.** 4.8 MB (brotli), 14.4 MB on disk.

### L112. DBML: a schema as a diagram and as SQL (2026-12-29)

The package `dbml` takes the schema of a database in DBML, the language of dbdiagram.io.

- **DBML's own packages do the work.** `@dbml/parse` 13.1.1 is the compiler, with completion, definitions, uses and fixes made
  for an editor. `@dbml/core` has the exporters. Neither draws.
- **Graphviz draws the tables,** the one of the package `dot`. `schema.ts` writes the tables as Graphviz's HTML labels
  with a port for each column, and the ends of the lines are its own arrows of the crow's foot notation. D2 has
  tables too, but is eight times the download. About 330 lines are ours.
- **A table's places are DBML's own** (the framework's D268): its definition, and each end of a reference that names it. A reference inside
  of a column stands for both of its ends, so there the cursor marks both tables.
- **The parsers of SQL are left out of the bundle.** The exporters take one function from the files that read four dialects of
  SQL, with 15 MB of parsers. The build puts empty classes in their place, so nothing here reads SQL.
- **The hints are DBML's, as they are.** `>` says that each row on the right has at least one on the left; the examples use `?>`,
  any number, which gives no hint.
- **Notes are told and not drawn.** Those of a table and of its columns are in the label of its area, which the framework's
  next version shows at the pointer, and in the drawing's words. A note can be several sentences, which would push the
  tables apart.
- **Left out:** SQL for SQLite, which DBML does not write; formatting, for which DBML has nothing; the reader's own colours
  of a table, since the drawing has the page's.
- **Size.** 0.61 MB (brotli), 2.8 MB on disk.

### L113. Catala: a law and its program in one text (2026-12-29)

`catala` takes a text in which each article of a law stands above the code that says the same. What makes it worth showing
is the way back: which article gave a value. So its second output is that, beside the results.

- **Upstream's own entry for the web, and its own language server.** Catala 1.3.2 has an interpreter for a page
  (`compiler/web`), and catala-lsp is OCaml too. npm has neither, so Nix builds both from their releases into one script with
  js_of_ocaml. It is Apache-2.0; bindlib and ubase in it are LGPL-3.0.
- **Three patches,** some 170 lines with their context: yojson 3 in place of 2; the interpreter for the web runs every
  scope marked `#[test]`, as Catala's command does, and gives the trace that its runtime keeps, as JSON; a message has
  a line for each place that it is about, which upstream's form for editors leaves out. The trace is Catala's own. The
  package decides no question about the law.
- **An error in the editor leads to its other places** (the framework's D267), with what Catala says of each: "Type money is
  coming from" the line that declares it.
- **A contradiction** shows only in a run. It is underlined at the first of the two lines, and the message quotes the
  other. In Why each of the two articles is a part of the tree, which leads to its place.
- **About 480 lines of TypeScript and 170 of OCaml are ours,** more than thin glue would be. The OCaml stands for the channels,
  clock and processes that the server asks of a system. The TypeScript hands on the server's answers (`lsp.ts`) and turns the
  trace into two trees (`trace.ts`).
- **Two workers.** The compiler keeps its options and errors in global variables, so a run and the editor would disturb each
  other.
- **JavaScript alone.** A check takes some 10 ms and a run some 100 ms, so a second build for WebAssembly would only double
  what there is to test.
- **The cases are scopes marked `#[test]`,** all of them in one run. A choice of the scope would be a list that the manifest
  cannot know, since the scopes are the reader's.
- **Why shows a value with its article,** then the articles that were asked and do not apply, by the headings of the law. A
  definition without a condition or an exception has its article alone.
- **The grammar is the package's own,** with Markdown around the code. The one of Catala's extension colours `or` inside
  `order`, and gives the prose no colour. The editor has no numbers beside its lines: articles have numbers of their own.
- **Left out:** the French and Polish syntax, each a lexer and a grammar more; `Include` and modules of the reader's; the
  formatter, a program of its own; the server's lenses, which start a terminal.
- **Known:** a column counts code points, so an error behind an emoji is underlined one place off. The server offers
  completion only once the law has been valid, and knows where a library's types are defined, but not its functions.
- **Sizes.** 1.1 MB to download, 8.2 MB as an npm package.

### L114. Beancount: a ledger, read by rustledger (2026-12-29)

`beancount`, also `bean`, takes a ledger in the plain-text format of Beancount.

- **rustledger, not Beancount itself.** Beancount is written in Python and C, and would need Pyodide, 10 MB, for each reader.
  rustledger is a maintained implementation in Rust that publishes a build for the web, `@rustledger/wasm`, with what an
  editor asks for: errors, hover, completion, definitions, references and a formatter. It is GPL-3.0-only.
- **Its module is taken as it is,** from npm by hash. The module's licences and the places of its source are made from the source of the same
  release, since npm's archive names none of the crates.
- **rustledger computes every number.** The balances are one query in BQL for each level of the accounts, and the journal is
  another. About 440 lines are ours: they set what it answers into tables and bars, and find the place of an error.
- **One worker** reads a ledger once for the editor and the outputs. Nothing in it runs without an end.
- **Balances first,** since a first look at a ledger is what each account holds. It is a table with the accounts set in by
  their depth, not a tree item: a tree has no columns, and amounts are read down a column.
- **An amount is written as the ledger writes it,** with a space that does not break before its currency. The
  framework's table puts a column of one currency at the right. One of several stands at the left.
- **Journal follows the cursor:** the entries of the account in its line with the balance after each. On a line without an
  account, and in a page whose results are made at its build, it has all entries.
- **Query answers the ledger's own `query` lines,** Beancount's way to keep a question with the numbers. A page's own query is a
  parameter of the output, so a reader can have a field for it.
- **An error stands where the mistake is:** at the account, where it names one, or else at the first line of its entry.
  rustledger gives the whole entry, with the empty lines behind it.
- **Left out:** `include`, since the package takes one file; hover on tags and
  payees, and errors in a query before a run, which it does not give. Plugins in Python cannot run, and a line that names one
  is an error. Those that rustledger has are run.
- **Sizes.** 1.6 MB to download, 6.9 MB as an npm package.

### L115. AlphaTex: sheet music that a reader sees and hears (2026-12-29)

`alphatex` takes sheet music and guitar tab in the notation of alphaTab, draws it, and plays it with each note marked
in the text and in the score. The sound is the framework's `audio/wav`.

- **What is not ours.** alphaTab 1.10.0 (MPL-2.0) reads the text, draws the score, makes MIDI and Guitar Pro files, and
  renders the sound. Its own language server is the editor. Both come from npm, fetched by hash and unmodified, so the
  npm lock stays as it is. alphaTab's script is a file of its own that both workers load.
- **What is ours** is a bridge between the server and the page, a canvas, the times of the notes, and the verdicts of an
  exercise. No parser and no engraving is ours.
- **The letters of the music font become outlines.** alphaTab writes a clef or a note as a letter of the font Bravura.
  A picture in a page can load no font, so the package registers a canvas, by alphaTab's own way to add one, which
  draws the outline of each letter. The build takes the outlines from the font's SVG file.
- **alphaTab's logo stays.** alphaTab draws it at the first line of a score of more than ten bars or of more than two
  tracks, and its licence holders ask that nobody hides it without their permission. `checks.alphatex-behaviour` looks
  for it.
- **The instruments are alphaTab's `sonivox.sf3`** (Apache-2.0, 0.3 MB), fetched at the first sound. Its better
  `default.sf3` is under the licence of GeneralUser GS, which is not on our list. alphaTab 2.0 will drop
  `sonivox.sf3`, so that update has to choose again.
- **One tab, the player above the score.** A reader listens and reads at once. With a tab for each, the
  player and the score are never on the page together. A mistake is listed once, under the score.

  **Amended 2026-12-29.** Between the two stands the wave of the sound, the part `sound.wave` (the framework's D269).
  The player stays above it, since it has the words that a wave lacks: what is heard, what is sung, and why nothing
  can be played. A page of Paidia 1.2 cannot read a group with a wave, and gives Sound and Score a tab each.
- **The wave has a row for each instrument.** The package plays each by itself, from a MIDI file without the notes of
  the others, and the sound is the sum. alphaTab's synthesizer adds in the same way: the sum differs from its own mix
  by less than a millionth. So nothing is played twice. alphaTab's volume of a track would also give each alone. But
  it computes the notes that are not heard too, and the mix would be one more pass: for five instruments of 30 seconds
  that takes 1.8 s more, and this way 0.4 s.
- **An instrument is a channel of MIDI.** All tracks for drums share one, where a closed hi-hat ends an open one, also that
  of another track. Played apart, the two would sound on. So they are one row, with the names of both. The clicks of the
  metronome are in the sound and in no row.
- **Ten minutes of instruments at most,** one after the other. The synthesizer makes its echo for each instrument, which takes
  some 3 ms for a second of the piece, so a piece at this limit is ready some two seconds later than without the
  rows. A longer one has one wave, and so has one with more than 16 instruments, which is as many as a page draws.
- **Pages 600 pixels wide.** That is how large alphaTab draws notes, about three bars to a line. A phone shows a
  page smaller, with a button for the full size. At 340 pixels a line had one to three bars, and a score
  was many screens long. A page ends after 1,200 pixels, so that no picture of a long piece is too large.
- **The places of the beats are alphaTab's own,** as its player uses them to follow the music. Each beat is an area of the
  picture (the framework's D268) with the range that the sound's cue has too. So the page marks the note that is heard, and a
  press on a note leads to its text.
- **One channel at 22,050 Hz,** or at 11,025 Hz for a piece of more than three and a half minutes, so that seven
  minutes fit into the 9 MiB of a sound.
- **Speed and metronome are parameters.** They serve practice. A choice of instruments does not come: a track is a
  few lines of text, which `/*` and `*/` take away.
- **An exercise compares what is heard,** bar by bar: pitches, starts and lengths. So a fret and a letter for the same
  note are the same answer. The message says where the first difference is, and not what is right.
- **The check listens.** It finds the pitch of each note in the samples, and compares the length, the loudness and the
  marked places with the text. It also looks where in the piece each instrument is heard.
- **Size.** 0.76 MB (brotli), 0.3 MB of it the instruments, and 2.6 MB as an npm package.

### L116. Agda, BQN, Lean and Rzk: symbols by the names of their own editors (2026-12-29)

The reader types `\to` and gets `→`: the framework's `editor.abbreviations` (D260), with a table in the package.

- **The names come from each language's own editor,** so that they are those that its readers know: for Agda and Lean
  their extensions for VS Code (`agda-mode-vscode`, MIT; `vscode-lean4`, Apache-2.0), for Rzk its playground
  (BSD-3-Clause). `outdated` watches the two extensions. Agda's mode for Emacs has a newer table, but takes `\to` and
  `\lambda` from an input method of Emacs, which is under the GPL.
- **`languages/symbols.ts` reads the three forms** at build time, for `modules/languages/_symbols.nix`, which also writes the
  notice that goes with the table.
- **A list by hand stands first,** `languages/<id>/first-symbols.json`: the reader sees the table's order after a `\`, and
  Agda's begins with rare arrows. It also gives seven names of Agda's another symbol, since the first of several counts
  here and no key goes on through them: `\leq` is `≤` and not `<`, `\langle` is the `⟨` of the standard library and not `〈`.
- **What a keyboard has is left out of Agda's table.** Its `\(` gives `(`, which would take the `\` from the
  function `\(x : A) → x`. Marks that only change the letter before them are left out too, and names with a space.
- **Rocq has no table.** In its text a `\` ends `/\`, and a name follows at once in `A/\forall x, B`: that would become
  `A/∀ x, B`. coq-lsp's own symbols stay, which come only where the reader chooses one.
- **BQN has its keys as names,** `\r` for `↑`, from its own project (ISC). A key says nothing of what its glyph does, so
  each has a title from BQN's help: the list shows `↑ \r Prefixes, Take`, and Ctrl+Space after `take` finds it. This needs
  Paidia 1.3.0.

### L117. The steps of an assembly program say what belongs together (2026-12-29)

L98 shows the whole machine after each step. A reader still had to work out which function a place of the stack belongs
to, what a register points at, and at which number of an array a loop is. The framework's state can say all that (its
D256 and D271), and `languages/steps.ts` does for the five packages. An older page ignores what it does not know.

- **The stack is cut at the functions that have not returned.** A function has the places below the stack pointer of its
  call. It is over once the stack pointer is above them, or at the same height and the program back at the caller. So a
  jump out of two functions ends both, and a function that keeps its return address in a register has a part of its own
  as well.
- **A place says where its number came from,** by the statement that stored it: `from rdi`; `saved rbp` for a register
  that a function has to give back; `return to main+8`. One that the program made room for and has not written is
  `unused`.
- **Each number on the stack is a place with an address of its own.** A compiler puts two numbers of 4 bytes into a word
  of 8, and names each by its address: `-4(%rbp)` and `-8(%rbp)`. So they are two places. What nobody wrote beside a
  number is an unused place, so that the addresses go on without a gap. A word that is written whole again is one place
  again. Characters beside each other are one text, of at most 8 in a place, since a buffer would else take a place for
  each. A vector stays a place for each word, with its numbers side by side.
- **128 bytes below the stack pointer are the stack too,** if the program writes there. A function without a frame keeps its
  values there.
- **The data at a label is one row,** `1.5 2.0 0.5`, and a register that points into it says at which number. The size of a
  number comes from the directive in the text (`dd`, `.word`), since no assembler here gives it with the symbol.
- **How a row is shown is decided once the program has run** (`languages/steps-memory.ts`). A text is one, but its
  characters stand apart if a register walks along it. Of a buffer, and of data without a label, the part is shown that
  the program wrote.
- **What is no row stays a place for each number,** as in L98: more than 32 numbers, and data that the program writes in
  other sizes than its directive says.
- **A vector that is loaded from data with a directive** is split as that says. Where nothing says what it holds it is
  halves of 64 bits. A vector is split from the first step on, so that nothing moves.
- **Of the flags of x86-64** ZF, SF, CF and OF are shown. PF, AF and DF are there if the program has an instruction that
  reads or sets them by name, since almost every step changes the first two.
- **The drawing is a part of Steps with the view `cells`,** and its tab, Diagram, stands before the list
  (`modules/languages/_steps.nix`). It is what a reader understands first. The list stays, because it has each number in
  hexadecimal and every register.
- **A run ends early if its steps are long.** The registers and the stack may take three quarters of what a trace holds.
  The rest is for the memory, which is known at the end. Until then the last steps of such a run were left out, though the
  machine had made them. A step has about 1,800 characters.

### L118. The editor and the run say what they know (2026-12-29)

A program that cannot start is marked before it runs, and a message says what helps.

- **JavaScript: TypeScript without `checkJs`.** Set to `false`, it hides what no program starts with: a second
  `let a`, `await` in a function that is not `async`, `break` to no label. Left unset, TypeScript tells these and
  checks no types.
- **JavaScript: misspelt names are hints.** Plain JavaScript gets such a hint of its own from TypeScript, but not for a
  name that a library declares: `words.lenght` stayed silent. So a second service checks the types of the same files, and
  only its "Did you mean …?" is told. `checkJs: true` for one service would take away the words of the text that
  completion offers where a value has no type.
- **Python: a name that a module has gets its import,** as a quick fix of ty's. ty's other fix, a comment that hides the
  error, is not offered, and neither is TypeScript's.
- **PHP: a program that opens an address hears that there is no network.** PHP gave the number of an error, and for `https`
  asked "did you forget to enable it when you configured PHP?", which is a question for whoever built it. The words are
  put into PHP's own message, so the output, the editor's mark and `error_get_last()` have them.
- **A library that is not there: the message names those that are,** in the run and in the editor, as in the languages of
  L61. A program that a reader brings from elsewhere often fails at this line first.
  - Python: `libraries.json` has the site's choice by the names that a program writes, so `PIL` and not Pillow. `tkinter`,
    which Python has and a browser does not, gets a sentence of its own.
  - Python also says that a program has no network, where Pyodide's sockets say "Host is unreachable" of every host.
  - R: also after `install.packages`, which cannot work here. Its editor marks no missing package.
  - Ruby: also without libraries of the site's. The editor marks no feature that is in Ruby itself and has no file, such as
    `set`.
  - Haskell: in place of GHC's "Use -v to see a list of the files searched for", an option that a page does not have. The
    output Compile keeps GHC's own words.

### L119. Python shows its bytecode and its syntax tree (2026-12-29)

Python has both in its standard library, so a reader sees what Python itself makes of the program.

- **Bytecode is what `dis` prints,** of the program and then of each class and function in it. It is an item of code whose
  instructions lead to the part of the program that they belong to, and not a table: its columns, labels and tables of
  exceptions are those that a reader finds in books and at Python's prompt. Only the addresses of code objects are left out,
  as they change with each run, and the lines are counted as in the editor.
- **The syntax tree has the names of `ast`,** and what fits into a word is in the label: `BinOp Add`, `Name x`. A field is
  named where a node has several.
- **Neither runs the program,** so both follow the text as the reader types.
- **`languages/python/listings.py` has a namespace of its own.** It uses functions of `runner.py`, and a name that both
  have would break the next run.

### L120. Effekt 0.91.0 (2026-12-29)

Built as L25 has it, with a new hash of the source; the dependencies are those of 0.90.0. The language changed in two
places, so a page's program may need a new word:

- The module `exception` has `throw` in place of `raise`. It takes the exception alone, without a message.
- A handler names the types of an operation that has some: `def choose[A](x, y) = …`.

### L125. Agda says what each name is and where it is bound (2026-12-29)

A load can give Agda's highlighting beside its errors and goals: for each name of the text its kind, and the file and
place where it is bound. The editor's worker asks for it with its first load, and makes from it the colours of names,
definitions and references. Agda's own editors work with the same answer.

- **Only names are coloured so.** Keywords, symbols, literals and the sorts stay the grammar's, which needs no Agda. A
  field has the colour of a function, since it is used as one (`right p`).
- **It comes once Agda knows what every name means,** also if a type is wrong after that. For a text that does not get so
  far the answer to the page is `null`, and the page keeps the colours that it has.
- **A definition in the standard library or in one of Agda's own modules opens there,** as in Go and Rust. The files are in
  the worker already.
- **A name that `renaming` gives** has no place in Agda's answer. Its place is then the one where it is given.
- **There is no rename.** An Agda name can be written in parts (`if_then_else_`), and Agda does not say which part of a use
  belongs to which part of the name.
- **What it costs:** 4 of Agda's 180 ms for an example, and nothing that can be measured where the time goes into the
  standard library. A text of 400 lines with 200 lemmas takes 0.97 s in place of 0.85.

### L126. OCaml and OxCaml: references, rename, signature help and case analysis (2026-12-29)

Merlin answers all four, and the two languages share the code (`languages/ocaml/lsp/lsp.ml`): these queries are the same
in OxCaml's Merlin.

- **A rename keeps what the program means, or it is refused.** The server types the renamed text before it answers. There
  the new name must have as many places as the old one had, and the program no more errors. So `x` does not become the
  name of another variable that would hide it.
- **Where one name stands for two, the other stays.** `{ x }` becomes `{ x = z }` or `{ z = x }`, and the parameter `~x`
  becomes `~x:z`. A label itself has no rename, since Merlin does not find its places.
- **A library's name** has its uses in the program as references, and no definition or rename: the package has no sources
  of the libraries.
- **Case analysis** is Merlin's own: on a value it writes a match with a case for each constructor, and on a match the
  cases that it lacks. It leaves a `_` where the reader writes.

### L130. MiniZinc's drawings: its own functions, pictures of ours (2026-12-29)

A model draws its solutions with the functions of `ide/vis.mzn`, a part of MiniZinc's library (`vis_gantt`,
`vis_geost_2d`, `vis_bar`, …). MiniZinc's IDE and its own playground show them. The output Drawing shows them here.

- **MiniZinc's functions and no syntax of ours.** A model that draws here draws in the IDE too. MiniZinc sends the
  data of a drawing as JSON, under a name for each drawing, and the name of a page of its library.
- **Its pages are not used.** They load D3 and vis-network from the web, which a playground cannot reach, and their
  colours are fixed. The three pictures for which it matters most are drawn here as SVG in the page's
  colours: a schedule, shapes in a plane, and bars (`languages/minizinc/drawing.ts`, `languages/chart.ts`).
- **A graph is the framework's kind.** The part of it that `vis_graph_highlight` marks stands out by its lines and
  its bold words (the framework's D241). MiniZinc's own page makes the rest faint, which then has too little contrast.
- **Lines and points are tables,** and a model's own page (`vis_server`) is a sentence. A model that uses one runs
  as any other.
- **A step for each solution, which opens at the best.** The steps have one scale, so that a schedule that gets
  shorter is seen to. While an optimization runs, the best solution so far is shown.
- **Columns lie down.** `vis_column` gives the same bars as `vis_bar`: a name then has room at any width.
- **Without places in the code.** The data name no line of the model, so nothing in a picture leads there.

### L131. SQL: tables joined by foreign keys are a diagram, a query's plan is a tree (2026-12-29)

- **The framework's kind for a graph,** and not Graphviz, which DBML draws with (L112): the page lays it out in its own
  colours, a press on a table leads to its statement, and the package grows by less than two kilobytes.
- **From SQLite itself,** `pragma_foreign_key_list`, of the schema that the script leaves. So a key that an `ALTER TABLE`
  adds is there, and one whose table does not exist is not.
- **The diagram has the names, the types and the primary key.** The tree below it has the rest: defaults, `NOT NULL`,
  views, indexes and triggers. Without a foreign key, or with more than 40 tables, there is the tree alone.
- **`EXPLAIN QUERY PLAN` gives the tree that the program `sqlite3` prints.** The rows that SQLite answers name their
  parents by number, which a table leaves to the reader. SQLite tells which statement it is (`sqlite3_stmt_isexplain`).
  A plain `EXPLAIN`, a list of instructions, stays a table.

### L140. The steps of a run, and Forth's (2026-12-29)

An output Steps shows a run under a slider: what ran, marked in the editor, and what the program then holds, as cells that
say what they were before. It is a tab beside Output. The program runs a second time when the reader opens it, so that
Run stays as fast as it was.

**What all have,** in `languages/trace.ts`:

- **The interpreter says where it is.** It calls the recorder at each place, and what ran before that place is a step with the
  state found there.
- **What only orders the text is no step,** such as a comment or a definition, unless it prints or changes something.
- **Hidden lines are no steps.** What runs in the setup that a page's author hides is a part of the step that called it.
- **1,000 steps,** as many as the page takes. Then the program is stopped, so one without an end is shown too.

**Forth.** Gforth has a hook of its own, `before-word`, called before each word that it reads.

- **The steps go into definitions.** There the hook also compiles a call that tells the stacks, as Gforth's own `~~` does. A
  tool that watches only the words of the program's lines would show `SQUARE` as one step, and `DUP *` is what a reader
  wants to see.
- **A word's text is what Gforth took for it,** up to where it reads the next: `VARIABLE X`, `." Hello"`. The worker needs
  no list of the words that read on.
- **Variables** are what `VARIABLE`, `VALUE` and `CREATE` make, and the program's own words that make some: a list of cells up
  to the next definition. An address on the stack is called by the variable there, `X` or `A+4`, with its number beside it.
- **Not shown:** locals and the return stack, which Gforth uses for itself too.
- **The stacks that a run leaves are cells as well,** in place of a table with a row for each. The number in
  hexadecimal stands beside one above 255.
- **The steps are drawn as memory cells too,** in the tab Diagram, which stands before the list
  (`modules/languages/_steps.nix`, the framework's D271). A stack has places on each other, as many as the run needs at
  most, so that it does not jump. An array is a row of numbered boxes.

### L141. Python's steps (2026-12-29)

Python's Steps (L140) are statements, with the variables of the program and of each call under way. Other tools draw objects
with arrows between them; here an object is written where a variable holds it, and a second variable with the same one says
so: `same as point`. That is what the arrows are for, and it reads on a narrow page too.

- **`languages/frames.ts` is for every language with variables.** The interpreter tells it the place and the calls with their
  variables as text, and it finds what is new, what changed and what is the same object. What a value looks like is the
  language's own to say, in its own words.
- **`sys.monitoring`, not `sys.settrace`.** Python 3.12 added it for this: it listens to the program's functions alone, so
  a library runs at full speed, and a program that sets a trace function has its own. Run never turns it on.
- **A step is a statement,** also over several lines. A lambda, a comprehension and the body of a class are a part of the
  statement that they stand in: their steps would be more than a reader wants to go through.
- **What a call gives is a cell,** `returns` or `yields`, and then the caller's statement goes on.
- **Left out** are modules, imported names, names such as `__name__`, and a function or a class under its own name: the
  text says what they are. A variable of the program is never left out. Six calls are shown, the innermost, with the
  number of the others.
- **Of a long value the beginning is shown,** some 200 characters or 20 parts, and how much there is: `100 items`. Its last
  bracket or quote stands there in any case, so that it can be drawn. An address says nothing and is taken out. Of an object
  of the program's own class the attributes are shown, read without calling the program.
- **A session is not used.** Steps run after the reader's run, so a cell would run twice in its session. They show the cell as
  a program of its own.
- **The input is what the reader typed for the run before** (`languages/last-run.ts`), and nobody is asked again.
- **The steps are drawn as memory cells too** (L140). A list or a tuple is a row of numbered boxes: a sort is easier to
  follow there, and of a list that grows only the new value is marked. A dictionary, a set or an object of the program's own
  class is a row too, with the keys or the attributes, if it has any, in place of the numbers. The interpreter says how many
  values it wrote and whether they have numbers. A value that writes itself, such as an array of NumPy, is one box.

### L142. Lua's steps (2026-12-29)

Lua's Steps look like Python's (L141). They come from Lua's own hook, `lua_sethook`, on which its debug library is built.

- **C hears, Lua writes.** The hook in `playground.c` hears of each line and each call of the program's own functions.
  `languages/lua/steps.lua` writes what is in the variables. It is a chunk beside the program, and the program finds no
  name of it.
- **Lua knows lines, not statements.** The worker finds which lines are one statement from the brackets and the keywords
  of the text, and the name of a function that is defined there.
- **A table is written with its fields,** the list first and then the names in their order. What is in its metatable is
  the text's to say; a table that only holds functions says how many: `{}`, `2 functions`.
- **A name whose block has just ended is still shown once:** `y` after `local y = x`, the last statement of a loop. Lua
  itself no longer has it then, but its value is still there.
- **A `<const>` that Lua knows before the program runs** is no variable, and is not shown.
- **The steps are drawn as memory cells too,** as in Python (L141). The boxes of a list have numbers from 1, as Lua counts. A
  table with a field has none, only the names of its fields: numbers and names above one row would be hard to tell apart.

### L143. Ruby's steps (2026-12-29)

Ruby's Steps look like Python's (L141). They come from Ruby's own `TracePoint`.

- **It listens to one compiled program.** `TracePoint#enable` takes the instructions to listen to, those of `main.rb`, so a
  library runs at full speed. The watcher, `languages/ruby/steps.rb`, is loaded before the program, which finds no name of it.
- **Prism finds the statements,** in the Ruby that stays for the editor's questions. A statement goes up to the first one
  inside it: `[1, 2].each do |x|`.
- **A block belongs to the method that it stands in,** as a loop does: its variables stand beside the method's while it runs.
  Ruby writes with blocks what others write with loops, and a group for each would hide that. A lambda is a function, with
  a group of its own; so is a block whose method has ended. A block on the line of its statement is a part of that.
- **A variable is shown once the program has set it,** also to nil. Ruby knows the names of a method from its start, each
  with nil, and would show some that the program has not come to.
- **An object is written as `inspect` does it,** without its address: `#<Stack @items=[1]>`. An `inspect` or `to_s` of the
  program's own is not called, as it may print or change something.
- **Two names of one text are not marked.** A text can be changed in Ruby, but most are only handed on, and the note would
  stand at each call.
- **Trace points say nothing of the body of `def twice(n) = 2 * n`.** Prism does: the call is then the place.
- **The steps are drawn as memory cells too,** as in Python (L141): an array with numbers, a hash, a set, a struct or an
  object with its keys or its variables.

### L145. Prolog: terms as trees (2026-12-29)

- **Asked for as in SWISH,** the web page of SWI-Prolog: `:- use_rendering(svgtree).`, with its option `list(false)`. A
  program from there runs here, and its answers look alike. The directives for SWISH's other renderers (chess, sudoku,
  tables, …) are accepted and draw nothing. The option `filter`, which calls the program, is not there.
- **A picture of ours, as linguists draw one** (`languages/prolog/tree.ts`): names without boxes, and the arguments in their
  order, so that the words of a parse tree read as the sentence. The framework's graph does not keep the order of what
  hangs on one node, and with its boxes a short sentence is wider than a telephone. Its tree item grows by a
  line for each name, so that two readings of a sentence do not stand on one screen.
- **The tree stands in the place of the term's text,** which says the same in brackets. That text is the picture's own, for
  who does not see it and for a copy. An answer's other values stand before it as a table.
- **Limits.** 20 answers are drawn, and the table has the others. A term of more than 300 names stays text.

### L146. Beancount: the expenses as bars (2026-12-29)

- **The expenses alone.** After what each account holds, the first question to a ledger is where the money went. What the
  other accounts hold is one number each, which the table has. A line over time needs many months, a long ledger for a
  page.
- **Bars, not a ring or a treemap:** lengths from one line are read exactly, small amounts keep their name, and a
  refund, which is below zero, has its place. The accounts are set in by their depth as in Balances, but the largest stands
  first, since that is what one looks for.
- **A picture for each currency.** Amounts in two of them have no common scale. A ledger may name a price, but not for each
  day, so nothing is converted.
- **Amounts are as rustledger writes them.** Only the length of a bar is a number of JavaScript.
- **A bar leads to its entries:** the line that opens the account, and each posting to it and to the accounts below it in this
  currency.
- **The chart is `languages/chart.ts`,** which now sets a row in by any depth.

### L147. Clingo: answer sets as graphs (2026-12-29)

- **The atoms are clingraph's** (`node/1`, `edge/1`, `attr/4`), the usual way to draw an answer set, so that a program
  written for it draws here too. clingraph itself needs Python and Graphviz. What is ours reads three predicates and gives
  the framework's own graph (`languages/clingo/graph.ts`).
- **Also a plain `edge(X,Y)`,** which most programs about graphs have: they are drawn without a line more. An edge that is
  there both ways is one line.
- **The atoms that the program shows,** as with clingraph, so `#show` decides here as in every other output. A term is
  enough: `#show attr(node,X,style,bold) : station(X).` leaves the rules alone.
- **Lines without arrows,** which is clingraph's default. It takes arrows as an argument of its command. Here the program
  asks for them, by Graphviz's attribute `dir`.
- **No colours but the page's.** A colour is a word behind the label, which is also read aloud, and what is bold or
  filled stands out. If all is, nothing does.
- **A step for each answer set,** open at the best one of an optimization. While it searches, the best so far is shown.
- **Left out:** Graphviz's other attributes and its layouts, several graphs by name, templates in labels, and animations.

### L150. C# and F#: references, rename and imports (2026-12-29)

- **References come from the last check.** The editor asks for them when the cursor rests, on the one thread that also
  checks. So each name of the text that is written like the one at the cursor is asked for its symbol, in the compilation
  that the check has made. In a program of 200 lines that takes 80 ms for C# after an edit and under 25 ms later, and
  5 ms for F#. Roslyn's own search (`SymbolFinder.FindReferencesAsync`) is not used: for a `ToString` it goes through all
  types of .NET, which took 2.4 s.
- **An override, what it overrides and what it implements are one name,** in both languages: a rename has to change all of
  them. So an override of a library's member has no rename, as the library keeps the name.
- **A rename keeps what the program means, or it is refused,** as in OCaml (L126). The compiler reads the program with the
  new name. There the name must have the same places, and the program no more errors. Roslyn solves most clashes itself
  (`this.n = n`, `System.Random`), but it lets a local function's parameter take over a variable of the same name. In F# a
  longer name can also move the first line of an expression away from the next ones, which counts as an error.
- **Roslyn's rename asks where to keep an index on disk,** which needs the current process. `languages/csharp/stubs.xml`
  has ILLink empty that initializer; nothing here reads what it sets.
- **An import comes from the documentation's ids** (`languages/_dotnet/imports.ts`), not from Roslyn's own fixes and
  completion of names that are not imported: those first make an index of all assemblies, and F# has none. The ids name
  the types of .NET, and the worker has them for hover. Where hidden code of the page is in the way of an import, none is
  offered.
- **F#'s compiler proposes names for one that it does not know** (`suggestNamesForErrors`), as `dotnet build` does. The
  message shows them, and each is a quick fix. Roslyn's compiler proposes none.
- **Without:** a definition in the library, whose sources are not in the package; the types of `var` and `let` in the text,
  since F# shows them in the output Types; and colours by meaning, which would classify the whole text after each edit on
  the thread that checks it.

### L165. C and C++: a struct in memory is a picture (2026-12-29)

The output Memory layout (`layout`) draws each struct, class and union of the reader's: bytes in rows from the left,
each member as wide as it is large, and the padding hatched. The order of the members then shows what it costs.

- **From clang's debug information** (`-g -fno-eliminate-unused-debug-types`), which has every type of the program with
  the place, the size, the type and the line of each member, in the text of LLVM's IR that two other outputs read
  already (`languages/cc/debug.ts`). The dump that clang has for this (`-fdump-record-layouts-complete`) names no line,
  and prints 3,600 lines of the library beside a program that includes `<string>`.
- **A picture of its own and not the framework's drawing of memory cells.** There a box holds a value. Here nothing has
  run yet, and what is shown is where each member lies and what stays empty between them.
- **A row has eight bytes, or four** where nothing in the type is larger than that. So a number that lies across two
  rows is one that is not aligned.
- **What a type builds on is a part of it:** the pointer to the virtual functions, and the members of a base where they
  lie. A virtual base has no fixed place in the debug information; it is one part with the padding around it.
- **The reader's types alone:** those of the code and of the files beside it. A press on a member leads to its line.

### L166. LLVM IR: the interpreter's steps show the values and the memory (2026-12-29)

The interpreter lists what each instruction gave (L48). To know what `%total.1` is thirty steps later, a reader had to
go back through the table. The output Steps (`steps`) is the same run as a trace: after each instruction the values of
its function, those of the calls that wait for it, and what the program's variables hold in memory. Its part `diagram`
draws them as memory cells, in a tab of its own, as for the assembly languages (L117).

- **From the same words of the interpreter** (`languages/llvm-ir/steps.ts`), which now lists as many first steps as it
  is asked for: 1,000, the most that a trace has. The table keeps its 150 and 50.
- **Memory is what the text says of it.** `llubi` tells the value of an instruction, and a `store` has none. So a
  `store` is read from the text, and a `load` says what is there in any case. A place that a function such as `memcpy`
  wrote is left out until the next `load`.
- **A place has the name of what it lies in,** `new+8`, as the interpreter calls it, and a pointer says that name. Where
  several blocks have one name, as those that one `malloc` gave, it says the address. A variable that nothing was stored
  in yet says `undef`, LLVM's own word.
- **What the program printed is not under the steps:** it would stand there from the first step on. Output and
  Interpreter have it.
- **Values have no type:** the instruction above them says it. A vector, or an array of numbers, is a row of cells.

### L170. Python's `turtle` draws an SVG image (2026-12-29)

Schools begin with `import turtle`, and Pyodide has neither that module nor tkinter, which it draws on. It works in every
Python package now, since it is a part of the standard library.

- **The turtle is CPython's own.** The build fetches `turtle.py` of the version that Pyodide has, and changes the two lines
  that import tkinter. It fails if they are not there or if another line imports it. So a new version of Python brings its own
  turtle, and what a course says of it holds.
- **`languages/python/turtle_svg.py` stands in for Tk's canvas,** and only for the calls that `turtle.py` makes: it keeps
  lines, polygons and words, and writes them as an SVG image. It knows nothing of turtles. What else a program asks of the
  canvas is an error that names it, so no picture is wrong without a word.
- **Not svg-turtle,** a package with the same purpose. It takes no `indigo`, `teal` or `lime` and six more of the web's
  colours. A turtle that goes on after `clear()` is an error there. Its classes belong to one loaded `turtle`, so two programs
  at once could not have a drawing each. It also needs svgwrite, which its author has declared inactive.
- **The colours are X.Org's `rgb.txt`,** the names that Tk knows, taken from the source that nixpkgs has. Most of that text is
  under `MIT-open-group`, which `.claude/rules/licences.md` allows for it.
- **Each program loads the module for itself,** other than the rest of the standard library, because the drawing is the
  module's state. A session keeps its own. That costs about 40 ms for each run that imports it, and a program without a turtle
  nothing: the archive is fetched when a program imports `turtle`.
- **The picture is still.** An animation would need a picture for each move, or a page that draws, and a program that
  computes cannot hear a click. `tracer` and `speed` therefore change nothing, and the first `onclick`, `onkey` or `ontimer`
  says so.
- **The width of words is a guess,** as nothing here knows the reader's fonts. It is rather too wide, so no word is cut
  off. After `write(…, move=True)` the turtle therefore stands too far to the right, most of all after narrow letters.

### L171. Python with Manim: the page draws the animation (2026-12-30)

Manim makes the films that explain mathematics, and its programs are Python. Its Community Edition draws with Cairo
and moderngl and writes files with FFmpeg, none of which works in a page. ManimGX has the same names on an engine of
its own, and its project publishes a wheel for Pyodide and a player in WebAssembly. So nothing is ported here.

- **A package of its own, not a library of Python's.** Its wheels are 20 MB, it is not among Pyodide's packages (L28),
  and it needs a renderer, which a site has to let draw. `python` stays as small and as closed as it was. Both are
  made by `modules/languages/_python/package.nix`, and the workers are the same files, so what `python` learns this
  one has too.
- **The program records, the page draws.** Pyodide's worker has no graphics device in most browsers. ManimGX can
  record a scene there: each shape once, and what each picture has of them. The run sends that as an item of the
  package's own kind, and the package's renderer (`languages/python-manim/render.ts`) gives it to ManimGX's player. A
  film of 15 seconds is 0.05 to 3 MB, is as sharp as the screen, and can be moved to any time. A video would need an
  encoder in the worker.
- **The default sandbox stays,** so on a site that sets nothing the item's text stands there: the scene, its length
  and what its docstring says. The renderer declares the policy `wasm` (the framework's D273), which allows it to
  compile WebAssembly and nothing else. The repository's own site is built at the default, and says on that page why
  nothing is drawn.
- **The controls are HTML of ours.** The player draws its own on the canvas, where no keyboard and no screen reader
  finds them. They are drawn at no size.
- **The frame has the page's ground.** A renderer gets the page's colours, and not whether the page is dark. The
  browser paints white behind a light document on a dark page, so the renderer takes the scheme from the ink.
- **`manim` is ManimGX.** Programs from books and courses begin with `from manim import *`, so a module of that name
  stands for ManimGX. ManimGX's own page on the differences from the Community Edition holds here too.
- **What the runner calls** is `_paidia_manim` (`languages/python-manim/films.py`), once at the end of a run that
  imported ManimGX: it shows each class of `Scene` that the program defines and that has a `construct`. Nobody has to
  write a call for it, as with `manim`'s own command. Two programs may be under way at once, so what one sets in
  ManimGX's `config` or by `set_default` is taken out when it waits, and put back when it goes on.
- **The libraries come with the engine.** Every program here imports Manim, so its wheels are no `lazy` files (D189), as
  those of `python` are: Run says the whole size, and nothing more is fetched while a program runs.
- **Steps go into the scenes.** A program defines them and the runner calls them, so without that Steps would show
  definitions. Of `from … import *` the steps leave out the names, as of any import, in `python` too: Manim's are more than
  a hundred.
- **A scene is cut, not refused.** After 3 minutes of film, 14 seconds of recording or 11 MB it ends there, the reader
  sees what there is, and a sentence says why. A run has 20 seconds, which begin again with each scene.
- **Typst is inside the engine,** and sets text and formulas. One of its fonts, NewCM10-Regular, is under the GPL-3.0
  with an exception for documents that hold it. Its hyphenation patterns and citation styles are those of Typst's
  package, and the notice is shared (`modules/languages/_typst/data.nix`). Slovak's pattern is under the
  GPL-2.0-or-later: as in Typst's package it is left out, here by an empty table in its place
  (`modules/languages/_python-manim/parts.py`). FFmpeg, which decodes sound, is under the LGPL-2.1-or-later. x264 is
  only in the project's other wheels.
- **No browser test sees the picture.** Chromium's WebGPU in software takes more than eight minutes for one of the
  player's shaders. The test puts empty shaders in place of the player's compute shaders, and tells pictures apart by
  what the player sends to the graphics device: that proves the film, its times and the controls, and not the shapes.
  Those were looked at on a graphics card, for every example.

### L172. GLSL: a shader on the reader's graphics card (2026-12-30)

The package `glsl` draws a fragment shader. Three programs do the work, none of them ours: the browser's WebGL
compiles and draws, Khronos' glslang says what is wrong, and SPIRV-Cross translates.

- **Two forms.** Most shaders that people meet have `mainImage`, as on Shadertoy, or a `main` with uniforms of its own, as in
  textbooks. `languages/glsl/program.ts` adds what is missing: the version, the precision, the uniforms that the program
  names, and the `main` that calls `mainImage`. The added lines are counted, so a message has the reader's line.
- **A shader in version 1.00 is drawn by WebGL 1.** WebGL 2 takes such a shader too, but has no `fwidth` for it.
- **glslang speaks first,** not the browser. Its messages are the same everywhere and exist without a graphics card, so
  the editor has them too. `languages/glsl/messages.ts` writes types and signs as the reader does, keeps one message for a
  line, and adds a sentence to three common mistakes: `1` for `1.0`, a missing `;`, and a function that is defined further
  down. The browser's compiler has the last word at a run.
- **The picture moves on the framework's canvas** (its D203), which a site turns on. At the default sandbox the program has
  no canvas on the page and leaves its first picture, so each example is good at 0 seconds. The parameter `time` chooses
  another moment. The package needs no other row of the sandbox.
- **A run draws until it is stopped,** so `translated` runs beside it (`sideBySide`). A shader that reads neither the
  time nor the pointer has one picture, and its run ends.
- **Too much work** ends in the loss of the WebGL context, as the browser's own watchdog decides. The run then ends with a
  sentence, and the next one has a new context. Nothing here can interrupt a card at work before that.
- **The browser tests** draw in Chromium alone. It has SwiftShader, a renderer in software, which `--enable-gpu` turns on
  where there is no card. Playwright's Firefox and WebKit give a worker no WebGL there, so they prove the sentence that
  says so. The loss is simulated by `WEBGL_lose_context`.
- **The conformance kit runs in Node.js,** which draws nothing. It proves that glslang takes each example and that each can
  be translated. The examples' pictures were looked at by hand.
- **The picture's words,** which a screen reader says, are the first sentence of the comment that the program begins with.
- **The build** is upstream's CMake under Emscripten, from the sources of nixpkgs, without a patch. Each command runs in a
  new instance. glslang is built without its optimizer and without HLSL as an input: 0.44 MB compressed, SPIRV-Cross 0.39.
- **Two licences joined the list:** `MIT-Khronos-old`, which is MIT with a sentence on Khronos' registry, and `AML-glslang`,
  NVIDIA's notice on glslang's preprocessor. It permits use, change and redistribution, and asks to keep the notice and not
  to advertise with the name, as `BSD-3-Clause` does. It adds that it grants no patents.
- **The grammar is our own.** The one that Shiki has names no licence.
- **Without:** WGSL, which needs another compiler (naga or Tint) of a megabyte or more; textures, several passes and sound,
  which need files or a page of their own; vertex shaders.
