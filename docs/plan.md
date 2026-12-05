# languages: the plan

The ready-made language packages for code-playgrounds. The framework's `docs/plan.md` records
the architecture and every decision up to the split, the languages' included. This file points
to them and holds the decisions made here since. Numbers are `L1`, `L2`, … and stay.

## 1. Decisions made before the split

They are the framework's, under their numbers (`github.com/playgroundkit/code-playgrounds`,
`docs/plan.md`):

| Language | Decision |
|---|---|
| OCaml | D22, several engines and steps D62, the Check library D60 |
| Koka | D23, fip diagnostics and wrong JavaScript refused D59 |
| Effekt | D24 |
| OxCaml | D25 |
| Haskell | D26, local packages, a Compile output and the native GHC D58 |
| JavaScript, TypeScript | D27 |
| Python | D28 |
| Rocq | D29 |
| Agda | D30 |
| Rust (check only) | D31 |
| Logic, linear logic, modal logic, λ-calculus, calculi (deduxit) | D37, the evidence in panes D56 |
| SQL | D42 |
| Prolog | D43 |
| Gleam | D44 |
| Lua | D45 |
| Standard ML | D46 |
| Typst | D47 |
| Scheme | D48 |
| The site | D36 |
| Lean (not built) | D21 |

The partition for the inputs and the engine vocabulary are D70; the split itself is D72.

## 2. Decisions

### L1. A repository of its own, on the framework's published interfaces (2026-12-04)

Split from `code-playgrounds` as its D72 describes. The framework gives this repository four
things, and no other path crosses:

- the flake input `code-playgrounds` (its `lib`, `flakeModules.default`, `packages.npm` and
  `packages.test-harness`);
- its npm packages: `@code-playgrounds/worker` and `@code-playgrounds/protocol` (L10), and
  `code-playgrounds/*` imports: `core` and `conformance` (the engine, client, router and
  node-worker helpers a package's checks drive);
- the `playgrounds` command, which the npm package installs;
- the harness page the browser tests drive, and `code-playgrounds/testing/serve.js`.

Why: a language here is built as a site or any other project would build one, so what the
framework offers is tested by its own heaviest user. The npm package comes from the store
through `lib.npmOverrides` and `file:.playgrounds`, as the framework's guide (§6) describes.

### L2. The flake module fills the framework's registry (2026-12-04)

`flakeModules.default` imports the framework's module and sets `playgrounds.engines` to this
repository's `engines`; `engines.<id>` is `pkgs: args: package` as before (`lib.mkEngine`), and
the old `lib.mk<Lang>Engine` names forward to it. The options of `playgrounds.languages.<name>`
are the framework's, so a site changes its input and nothing else.

Why: the framework's module stays language-neutral; engines here are an attribute set a site
may extend with its own (`engines = inputs'.languages.engines // { … }`).

### L3. The packages build with the framework's `config.npmTask` (2026-12-04)

A check that runs Node on a package's worker (the conformance kit, the behaviour tests, the
exercises' catch) is `config.npmTask` with `files = [ … ]` and the installed npm package, not a
source tree that includes the framework's `packages/`. Why: the framework's sources are an
input, not a path in this tree, and `node_modules/code-playgrounds` is exactly what a site
gets. A check says `full = true` (L9).

### L4. The browser tests drive the framework's harness (2026-12-04)

`tests/prepare.ts` builds the directory the specs serve: `packages.playgrounds` (every
language, the frames, the element), the framework's `packages.test-harness` (the harness page
and its script) and two small pages (scopes, a chat's items with the logics). The specs call
`window.harness` (typed in `tests/harness.d.ts`) and use `code-playgrounds/testing/serve.js`
for the full and the no-header servers. Why: the harness changes with the framework and one
copy is tested there; the specs here test packages.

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

The Cachix cache `playgroundkit` (<https://playgroundkit.cachix.org>, public key
`playgroundkit.cachix.org-1:f5CGgy/b4sb3Yo56xjrkPcpCJVZ6ICglwuc8BZltxC4=`) holds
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
- **Where.** A Cachix organization, `playgroundkit`, with its own storage (5 GiB; Cachix drops
  the least recently used paths beyond it).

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
adds `packages.npm-workers` (only `code-playgrounds/protocol` and `/worker`) and
`lib.npmWorkersOverrides`. L10 replaces both with the scoped packages and `lib.npmWorkerOverrides`.

- **Two `node_modules` from one lock.** `packages.node-modules` installs the whole package
  (checks, tests, the site, the dev shell); `packages.node-modules-workers` installs the
  workers' part. `config.npmTask` uses the second unless given `full = true`, which every
  check does (`-examples`, `-sources`, `-behaviour`, `-limits`, `-messages`, `-structure`,
  `-engines`, the exercises, `unit`, `typecheck`, `e2e`): they import `code-playgrounds/conformance`
  or `/core`, or run `playgrounds`. The default is the narrow one so that a build that forgets
  nothing keeps the cache entry; a check that forgets `full` fails to find its module.
- **Held by `checks.language-inputs`**, the framework's `lib.checkLanguageInputs` over every
  package here: no framework file outside its protocol layer, worker library and builder is
  among a package's inputs.
- **Verified** with throwaway changes to the framework's stylesheet, elements and core: of the
  88 packages, only `playgrounds`, `site`, `test-harness` and `node-modules` changed
  derivation; every language package kept its derivation path and, for `lua`, its bytes.

### L10. The workers import the scoped packages (2026-12-05)

The framework's D82 publishes `@code-playgrounds/protocol` and `@code-playgrounds/worker` as
packages of their own; the old names `code-playgrounds/protocol` and `/worker`,
`packages.npm-workers` and `lib.npmWorkersOverrides` are re-exports the framework removes.
Every worker imports the scoped names (the framework's `docs/migrating.md` has the `sed`), so
nothing a package builds mentions `code-playgrounds`, and nothing here uses an old name.

- **Three links in each lock.** The root and `site/` list `@code-playgrounds/protocol`,
  `@code-playgrounds/worker` and `code-playgrounds` as `file:` entries
  (`.playgrounds-protocol`, `.playgrounds-worker`, `.playgrounds`, git-ignored).
- **`packages.node-modules-workers`** is built with `lib.npmWorkerOverrides` (the scoped packages
  alone) from a lock without `code-playgrounds` and the packages only it needs
  (`modules/node-modules.nix`, `without`): a `file:` entry nothing overrides cannot be
  installed, and a package kept only for the full one would move every worker's derivation when
  its version moved. `packages.node-modules` keeps `lib.npmOverrides`.
- **Checks and tests** still import `code-playgrounds/core` and `/conformance`, and run in the
  full `node_modules` (`full = true`).
