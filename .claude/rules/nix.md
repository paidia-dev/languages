---
paths:
  - "flake.nix"
  - "modules/**"
  - "nix/inputs/**"
  - ".envrc"
---

# The flake's modules

The dendritic pattern: flake-parts, one module per concern, in two parts.

- **`flake.nix` holds the inputs `nixpkgs`, `flake-parts` and `paidia`, and the lister
  of `modules/`.** Every other input is in `nix/inputs/flake.nix`, with its own `flake.lock`,
  read by the flake-parts partition `full`. A project that uses this flake locks the first
  three; the partition's are read when a language is built. `nix flake update --flake
  ./nix/inputs` moves them; `checks.partition-pins` keeps the partition's nixpkgs and
  flake-parts at the root's revisions.
- **Where a module goes.** A file directly in `modules/` is evaluated by the root and by the
  partition, so it may use nixpkgs, flake-parts and the framework only (`lib`,
  `flakeModules.default`, `templates.nix`, `node-modules.nix`). A module that names another input goes in `modules/languages/` (a language package and its
  engine) or `modules/dev/` (dev shell, formatter, checks, the site). `packages`, `checks`,
  `devShells`, `apps`, `formatter` and `engines` come from the partition; `lib`,
  `flakeModules` and `templates` from the root, so a root module reads a language through `inputs.self.engines`.
  The framework's `lib` is `cp` in a module's arguments (`modules/flake-module.nix`).
- **One concern per file.** Every `.nix` file under those directories is a flake-parts
  module, found by the lister in `flake.nix`. A path segment starting with `_` is skipped: a
  helper a module imports by hand.
- **Header comment first.** Every module opens with what it builds and why each non-obvious
  choice. Change the comment with the code.
- **Share values through options,** declared where they belong (`nodejs`, `fileSets`,
  `npmTask`, `playwrightBrowsers`, `playwrightEnv`), never by importing another module's file.
- **Sources are filesets of exactly what a derivation reads** (`lib.fileset.toSource`), so an
  edit elsewhere rebuilds nothing. A new file a check reads goes into its fileset.
- **A language package** is one module, `modules/languages/<id>.nix`: it builds the package
  with `lib.mkLanguage`, offers `packages.<id>` and `flake.engines.<id>` (`pkgs: args:
  package`, which takes `id`, `name` and `aliases`: `lib.mkEngine` does that for a package
  without arguments of its own), and adds `<id>-conformance` (`lib.checkLanguage`). The other files it touches are listed in `docs/guide.md`, "In this
  repository"; among them the list `packageIds` (`modules/flake-module.nix`), so that the
  browser tests and the site see it.
- **A manifest's source names no default:** `editor.brackets` only where they are not `()`, `[]`
  and `{}`, and the like (the framework's `docs/protocol.md` says what an absent field means).
- **A manifest's `version`** is the language's own; where it is a tool's, it names the tool: `9.1.0, coq-lsp 0.2.4`,
  `Chibi-Scheme 0.12`. Readers see it on npm. The `description` ends with what is not there.
- **A toolchain names its source** in `toolchains`, beside its version (`modules/dev/outdated.nix`): `outdated`
  reads it. In the Nix code the version is written once; README's row and the plan's section repeat it.
- **To move a toolchain** follow `docs/guide.md`, "Move a language to a new version".
- **Checks** are named after what they check (`unit`, `typecheck`, `lint`, `claude-hooks`).
  Every check runs in `nix flake check`.
- **Nix sees only what jj has snapshotted.** A hook snapshots before each `nix` command; if
  a new file is missing from a build, run `jj st`.
- **No import from derivation, except OxCaml's opam solve.** A crate's dependencies are
  vendored from a lock file in the repository (`languages/gleam/compiler/Cargo.lock`,
  `languages/python/ty.Cargo.lock`; Python's wheels from `languages/python/vendor/pyodide-lock.json`),
  never read from a fetched source at evaluation time.
  `checks.all-systems-eval` evaluates every other system's derivation paths and leaves out
  only what holds OxCaml.
- **After a change:** build what it touches; `check` once before the work is done (AGENTS.md). `nix flake show` gives a
  quick look at the outputs.
