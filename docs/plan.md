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
- its npm package, as `code-playgrounds/*` imports: `worker`, `protocol`, `core` and
  `conformance` (the engine, client, router and node-worker helpers a package's checks drive);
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
gets.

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

### L7. CI fills a public binary cache (2026-12-04)

`.github/workflows/cache.yml` builds `packages.playgrounds` on each push to `main` and pushes
every path it builds to the Cachix cache `playgroundkit` (<https://playgroundkit.cachix.org>,
public key `playgroundkit.cachix.org-1:f5CGgy/b4sb3Yo56xjrkPcpCJVZ6ICglwuc8BZltxC4=`). The
author's choice of 2026-12-04: CI fills the cache, and its token is only the repository secret
`CACHIX_AUTH_TOKEN`; a site's CI reads the cache with no secret.

- **Only what the cache lacks is built.** Nix fetches each derivation the cache or
  cache.nixos.org holds and builds the rest. The Cachix daemon pushes each path as soon as it
  is built, so the next run reuses every compiler, engine and package that did not change, and
  a run that is cancelled or times out keeps what it finished. A run whose result the cache
  holds stops after evaluating.
- **Every path the run builds is pushed, not only the result,** but for what a run fetches as
  fast from its origin: sources and toolchains that are only unpacked (GHC's WebAssembly
  bindists, Rust's, wasi-sdk, binaryen), left out by the action's `pushFilter`. A full build
  is then 3.3 GiB compressed, against 20.7 GiB uncompressed with everything (measured
  2026-12-04), which the 5 GiB would not hold. A site builds its own selection of languages;
  each language it enables with no arguments is the same derivation as `packages.<id>` here,
  so it is fetched, and a language with a library of the site's own builds on cached
  compilers.
- **A site hits the cache only on this flake's nixpkgs:** `inputs.nixpkgs.follows =
  "<this input>/nixpkgs"` in the site. The reverse (this flake following the site's nixpkgs)
  changes every hash, and the site builds everything. README says so.
- **Where.** A Cachix organization, `playgroundkit`, with its own storage (5 GiB; Cachix drops
  the least recently used paths beyond it). Why: a site's CI on GitHub Actions cannot build the
  engines within its time limits, and the built directory is 352 MiB once nothing in it names
  the store (L6).

### L8. opam sources come from opam's archive cache first (2026-12-04)

The OxCaml toolchain's scope (`modules/languages/_oxcaml/toolchain.nix`) fetches every source,
a package's own and its extra sources, from <https://opam.ocaml.org/cache> first and its
upstream second, as opam itself does. Why: CI's first run failed when an upstream under
maintenance answered 200 with a page of its own; the checksum failed, and fetchurl tries the
next URL only when a download fails. A fixed-output path is named by its checksum and its
name, and the name stays the upstream's, so no output path changed.
