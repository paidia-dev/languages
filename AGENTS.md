# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-11-30). Area conventions go in .claude/rules/, procedures in .claude/skills/.
Block comments like this one are stripped before an agent sees the file. -->

## What this is

**languages** is the ready-made language packages for **Paidia**, the framework that
runs code playgrounds in the reader's browser (`github.com/paidia-dev/paidia`). README's table
lists them. Each is a package (a manifest, a TextMate grammar, workers speaking LSP plus
`playground/*` methods), built with Nix from the upstream project, with its checks, and a flake
module that puts them on a site. `site/` is a demo site on them.

The framework owns the protocol, the sandbox, the element, the Nix library, the conformance kit
and the docs. This repository was split from it (framework D72) and depends on it two ways: the
flake input `paidia`, and its npm packages, installed from the store
(`.paidia-*`, `lib.npmOverrides`; the workers' builds use `lib.npmWorkerOverrides`, L9, L10). Read the framework's decisions before changing
anything structural: each is `docs/decisions/D<n>.md` there (D1, D2, …), and its `docs/plan.md`
lists them; the languages' are among them (D22 to D31, D37, D42 to D48). This repository's
`docs/plan.md` holds what came after.

- `docs/guide.md`: the list of routes and what a language touches here. The framework's
  `docs/guide.md` is the route to a package; its `docs/protocol.md` is the protocol.
- The security baseline binds: a strict CSP sent as a header, no `style` attributes,
  inline scripts only by hash, never `'unsafe-eval'` or `'wasm-unsafe-eval'` in a page's
  policy (only in the sandbox frame's own).

## Status

Every language in README's table is built with its checks (conformance, examples, behaviour), its
engine (`engines.<id>`), its spec in three browsers (Scala's in two: WebKit runs it too slowly,
L30), and its page on the site. Lean (L23) and `rocq-server`, the newest Rocq with MathComp (L46),
run native on a remote only: their specs run them through one on loopback, and they have no page;
Lean's browser build waits for threaded variants. The languages' inputs are in `nix/inputs/` (the
partition `full`, as in the framework's D70). The binary cache `paidia.cachix.org` holds what a site
fetches, and for most languages what a package with libraries is built from (L65); the author fills
it with `cache-push` (L7). README's table of input says which take stdin and argv. A file that a
manifest marks `lazy` comes when a worker first asks for it (the framework's D189): Go's packs after
the first, Agda's and Rocq's standard libraries, C++'s `std`, Scala's compiler IR, LLVM IR's 64-bit
library, the names of Nix's `lib` and of Java's and Scala's classes, and a site's Python wheels and R
packages (L69). Each language in the browser is also an npm package, `@paidia/lang-<id>` (L74, `docs/npm.md`), built and checked. `npm/releases.json` names
the published ones: none before the first release, the author's, with the framework's 1.0.0. The one
workflow is that release's<!-- unpublished -->, never run<!-- /unpublished -->. Next: nothing
planned; fix-ups as consuming sites report them.

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: Subject" PATHS…`, one
   theme per commit. Never `jj new -m`. A machine-wide hook signs commits.
2. **Never push, move a bookmark, publish or deploy** unless the author asks in this
   session. The remote is `git@github.com:paidia-dev/languages.git`.
3. **This repository is public.** A tracked file or commit message may name the author's
   other projects only if they are public repositories meant for anyone to use (as a flake
   input, say); never their sites, private projects, people, a local path, or a particular
   conversation. Standing decisions are stated in their own terms. Notes for the projects
   that use this one go in `private/` (git-ignored). Change nothing outside this repository.
4. **Work through the plan without asking** (the author, 2026-11-30). Take its next step
   and any fix-up as soon as it is ready. Choose the best current, idiomatic solution;
   research when unsure; record each decision in `docs/plan.md` with its date and reason.
   Ask only before reversing a decision the author made, or an outward action they have
   not asked for in the session.
5. **Containment is not negotiable:** a package never needs `allow-same-origin` beside
   `allow-scripts`, a network, or a run without the reader's action (the framework's D5).
6. **Latest standard.** Each language defaults to its newest edition or standard.
7. **Licence: MIT OR Apache-2.0** for this repository's own code (the author, 2026-12-05;
   `LICENSE-MIT`, `LICENSE-APACHE`). A bundled toolchain keeps its own licences, and a package's
   `license` reads `(MIT OR Apache-2.0) AND <the toolchain's>`. A file derived from another
   project (a patch of its source, a vendored file) keeps that project's licence, noted in
   `REUSE.toml` and beside it. The licences allowed for a dependency, a vendored file and a
   bundled toolchain are listed in `.claude/rules/licences.md`: read it before adding any.
   One that is not listed there: ask first.
8. **No backend or port of our own** (the author, 2026-12-21; L47). A package reaches the browser
   by a build or a compiler backend that exists and that others maintain. A small patch is fine
   where it would otherwise not work. The author allowed four larger ones: the waits and locks of .NET
   on one thread, about 450 lines (L53, 2026-12-22); mends to TeaVM's class library for Java, about
   480 lines (L38, 2026-12-22); the command and the stand-ins around Nix's own evaluator, about
   890 lines (L44, 2026-12-22); and the checks that a Fortran program gets in Flang's own form, about
   380 lines (L54, 2026-12-22).

## Writing

All text, for people and for agents, follows `.claude/rules/writing.md`: concise, plain,
self-contained, no narration, ordered for the reader.

**Every doc stays current** (the author's standing instruction, 2026-12-04). A change fixes
each text it makes wrong in the same commit: README, `docs/`, comments, module headers, this
file, rules. Search for what changed (`rg <name>`) rather than recalling where it is listed;
`.claude/rules/writing.md` lists the texts that repeat a list. `checks.docs-languages` catches
a language missing from README or the guide.

## Layout

| Path | What |
|---|---|
| `flake.nix`, `modules/` | the Nix flake, one concern per module (dendritic). The files directly in `modules/` need only nixpkgs, flake-parts and the framework (`flake-module.nix`: `flakeModules.default`, `lib`, the id list; `node-modules.nix`, `ocaml-check.nix`); `modules/languages/` (each language package and its engine) and `modules/dev/` (dev shell, formatter, checks, site, e2e) are the partition `full` |
| `nix/inputs/` | the partition's inputs (`flake.nix`) and their lock; everything but nixpkgs, flake-parts and the framework |
| `languages/<id>/` | one language package's sources: workers, grammar source, examples, checks; `languages/logic/` holds the five logic packages; `languages/_remote/`, no language, is what the workers on a remote share (L46); the files beside the directories are what every language shares for a site's own libraries (`libraries*.ts`, `licences.ts`, `pack.ts`, L61); `checks.ts`, the verdicts of a page's tests, and `tests.check.ts`, which checks them in each language (L67); `expectations.ts`, the form of those tests in assembly and LLVM IR (L92); `titles.json`, the titles of tabs, options and groups in 27 languages (L70); `grammar-rules.ts`, rules of a vendored grammar written another way, so that it can be compiled (L73); `library-text.ts`, the text of a definition in a language's standard library, for the page (L69); `wasi.ts`, the WASI that a compiled program runs on (L90); `own-names.ts`, the place of a name on its line and the comment above it, for the editors without a compiler (L93); `class-names.ts`, completion of class names for Java and Scala, and `class-names-gen.ts`, which lists them in the build (L93); `beside.ts`, the mark in the code for what is wrong in a file beside it, and `files.check.ts`, which checks those files in each language (L91); `gather.ts`, how often a program in a worker of its own posts what it prints (L76); `ended.ts`, the sentences that say how a program ended (L77) and that it has no input (L90); `assembled.ts`, what the assemblers of ARM and x86-64 warn of (L82); `steps.ts`, the steps of an assembly program as a trace (L93); `outdated.ts`, the command `outdated`; `cache-parts.ts`, which finds what `cache-push` pushes (L65), and `native-server.ts`, for the adapters in front of a native language server (L72) |
| `modules/languages/` | each language's Nix module (`<id>.nix`), with helpers under `_<id>/`; `_remote.nix`, what the packages on a remote share; `_source.nix`, where the source of a bundled toolchain is (L74), and the helpers that gather notices (`.claude/rules/licences.md` lists them); `_files.nix`, the check of the files beside the code (L91); `_titles.nix`, each package's titles in other languages (L70); `_libraries.nix` and `_libraries-check.nix`, a site's own libraries (L61); `_listed.nix`, their names in a description (L84) |
| `site/` | the demo site, an Astro site on the framework's npm package |
| `tests/` | the Playwright specs of each language (`<id>.spec.ts`), `fixture.ts` (the `test` that each takes, which fails when a page breaks its policy, and `openHarness`), `prepare.ts` (the built directory and the framework's harness page), `serve.ts` (the three servers, the framework's `startTestServer`; the site's with Trusted Types enforced), `harness.d.ts`, `remote.ts` (the framework's engine server on loopback, for the packages that run on a remote, L46; `remote-page.ts` opens a playground of one in a spec), `libraries.spec.ts` (packages with a site's own libraries, L61), `files.spec.ts` (each language's example with files beside the code, L91), `side-by-side.spec.ts` (a program runs while another waits for a line, L72), `long-print.ts` (a print longer than one message, a step of each runner's spec), `check-tests.ts` (a page's tests, a step of the spec of each language that has them, L67), `module-sources/` |
| `npm/` | the npm packages (L74, `modules/dev/npm.nix`): `package.ts` (what a package gets beside the framework's `lib.mkLanguageNpm`), `check.ts` (`checks.npm`), with `licences.ts` (whether a package names what its files hold, L78) and `unpack.ts` (what is inside them), `release.ts` (versions, and what is staged and drafted against what was built), `releases.json` (what was published, written by `npm-release`), `sizes.json` |
| `.github/workflows/release.yml` | publishes the npm packages on a tag `npm-<date>` that the author pushes |
| `LICENSES/`, `REUSE.toml` | the licence texts, and the licence of each path that is not this repository's own (`checks.reuse`) |
| `SECURITY.md` | how a security hole is reported in private (the framework's D250) |
| `docs/` | `plan.md`, `guide.md`, `npm.md` (the npm packages, for the maintainer), `logo/` (the marks, drawn by Paidia's `docs/logo/make.py --all`) |
| `.paidia-core`, `.paidia-protocol`, `.paidia-worker` | git-ignored links to the framework's npm packages (`nix build paidia#npm-core --out-link .paidia-core`; `npm-protocol`, `npm-worker`; `site/` also `npm-astro`): the lock only |

## Commands

Run inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists
them.

| Command | Does |
|---|---|
| `tests [file]` | Vitest unit tests |
| `lint` | Biome lint, then `tsc --noEmit` |
| `check` | every flake check: the gate before a commit |
| `up` | update `flake.lock` and `nix/inputs/flake.lock` (`nix flake update --flake ./nix/inputs` moves the second alone) and commit both with jj |
| `outdated [<language or toolchain>…]` | for each toolchain the version here, the newest one and where that was asked (`toolchains` in each language's module, L77); changes nothing |
| `nix fmt` | format everything (a hook formats each edited file) |
| `paidia check <dir>` | the framework's command, from its npm package: check a built language package |
| `e2e [file]` | Playwright in three browsers on the built playgrounds directory (with the specs' own packages, `.#e2e-playgrounds`) and the framework's harness |
| `nix build .#<id>` | one built package (checks: `<id>-conformance`, and the language's own) |
| `nix build .#site` | the demo site |
| `cache-push` | push the packages, and the parts that one with libraries is built from (`checks.cache-parts`, L65), to the Cachix cache (L7): the author's to run; it asks. `--list` prints the paths and sizes, and uploads nothing |
| `nix build .#npm-<id>`, `.#npm-packages`, `.#npm-tarballs` | one npm package, all of them, their archives (`checks.npm`) |
| `npm-release npm-<date> [<id>[=patch\|minor\|major]…]` | write `npm/releases.json` for a release (`docs/npm.md`); it publishes nothing |
| `npm-staged npm-<date>` | compare what waits on npm for a release, and its draft on GitHub, with what is built here, before approving and publishing them: the author's, logged in to npm and `gh` |
| `python3 .claude/hooks/test_hooks.py` | test this repo's agent hooks |

## Conventions

- TypeScript is strict and erasable; tests sit beside the code (`.claude/rules/typescript.md`).
- Import the framework as its npm packages (`@paidia/worker` and `/protocol` in a
  worker, which imports nothing else of the framework; `@paidia/core/conformance` and
  `/highlight` in checks, `/testing` in the browser tests' servers), never by a file path.
- A worker's Nix module names each shared file of `languages/` that the worker imports in its `files`
  (`library-text.ts`, `typescript/adapter.ts`). A missing one fails the workers' build, not `lint` or
  `tests`.
- npm only updates `package-lock.json`; Nix installs `node_modules`. New packages must be
  at least 14 days old (`.npmrc`). Temporary exception, the author's of 2026-12-03: until
  2027-01-15, any version released before 2027 may be taken whatever its age (`before=` in
  the `.npmrc` files); versions released in 2027 keep the gate. On or after 2027-01-15, the
  `before=` lines, the dev shell's reminder and these notes go.
- Every Nix module opens with a header comment (`.claude/rules/nix.md`).
- After a change in the framework that this repository depends on, move the lock
  (`nix flake update paidia`), and the npm lock if its dependencies changed.
