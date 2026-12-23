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
the first, Agda's standard library, C++'s `std`, Scala's compiler IR, LLVM IR's 64-bit library, and
a site's Python wheels and R packages (L69). There is no CI. Next: nothing planned; fix-ups as
consuming sites report them.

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
   `REUSE.toml` and beside it. A new dependency or vendored file must be one of: MIT, BSD,
   Apache-2.0, LGPL, GPL-3.0 (a bundled toolchain only), EUPL-1.2, MPL-2.0, and permissive ones
   like them (ISC, Zlib, 0BSD, BSL-1.0, Unicode-3.0, CC0-1.0, Unlicense); for fonts also OFL-1.1,
   for data also the W3C Document licence (the author, 2026-12-02). For a bundled toolchain
   shipped unmodified, also PHP-3.01, GPL-2.0-only WITH Classpath-exception-2.0, EPL-1.0 and
   EPL-2.0 (L20); OpenJDK's `java.base` classes under the second also as Scala's class path
   (L30), and OpenJDK's javac, translated to WebAssembly by TeaVM with small published patches (the
   author, 2026-12-21; L38). For Pyodide's wheels of a Python package's `packages`, also MIT-CMU (Pillow)
   and PSF-2.0 (matplotlib); for libraries and fonts bundled unmodified inside an approved
   package, also FTL, IJG, Qhull, Bitstream-Vera, LicenseRef-BaKoMa, Knuth-CTAN and APAFML
   (L28). For MathComp in the Rocq packages, also CECILL-B (the author, 2026-12-18).
   For code inside a bundled toolchain, also `dtoa` (David M. Gay's number conversion) and
   `ICU` (the author, 2026-12-21), `TCL`, `Apache-1.0`, `OLDAP-2.8`, `BSD-4-Clause-UC`,
   `Beerware`, `PostgreSQL`, `Brian-Gladman-3-Clause`, `bzip2-1.0.6` and Scott E. Lee's terms for
   his calendar code, `LicenseRef-Scott-E-Lee`, `Spencer-94`, `SunPro`, `Unicode-DFS-2015`,
   `Unicode-DFS-2016`, `CPL-1.0` (CSDP), `GPL-2.0-only WITH Linux-syscall-note` (the kernel's
   headers), HOL Light's old licence, `LicenseRef-HOL-Light`, `BlueOak-1.0.0`, `HPND`, `SMLNJ`,
   `Boehm-GC`, `PSF-2.0`, MIT's and Symbolics' notices on `loop`, `LicenseRef-MIT-Symbolics-Loop`,
   Boeing's on `defpackage`, `LicenseRef-Boeing-Defpackage`, the Internet Society's on RFC 3492's
   sample code, `LicenseRef-RFC-3492`, `MIT-Wu` (Dart's `BigInt`), `Xfig` (R's X-splines),
   `libpng-2.0`, `HPND-sell-variant` (Fontconfig), AT&T's notice on R's `loess`,
   `LicenseRef-ATT-Loess`, the word "Unlimited" on R's packages KernSmooth and boot,
   `LicenseRef-Unlimited`, Olin Shivers' notice on the vector sort in Chez Scheme,
   `LicenseRef-Olin-Shivers`, `CC-BY-3.0` (the division of large integers in Chez Scheme), and code
   its author put in the public domain, `LicenseRef-Public-Domain` (the author, 2026-12-22).
   Any other: ask first.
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
| `languages/<id>/` | one language package's sources: workers, grammar source, examples, checks; `languages/logic/` holds the five logic packages; `languages/_remote/`, no language, is what the workers on a remote share (L46); the files beside the directories are what every language shares for a site's own libraries (`libraries*.ts`, `licences.ts`, `pack.ts`, L61); `library-text.ts`, the text of a definition in a language's standard library, for the page (L69), and `cache-parts.ts`, which finds what `cache-push` pushes (L65) |
| `modules/languages/` | each language's Nix module (`<id>.nix`), with helpers under `_<id>/`; `_remote.nix`, what the packages on a remote share; `_libraries.nix` and `_libraries-check.nix`, a site's own libraries (L61) |
| `site/` | the demo site, an Astro site on the framework's npm package |
| `tests/` | the Playwright specs of each language (`<id>.spec.ts`), `prepare.ts` (the built directory and the framework's harness page), `serve.ts` (the three servers, the framework's `startTestServer`; the site's with Trusted Types enforced), `harness.d.ts`, `remote.ts` (the framework's engine server on loopback, for the packages that run on a remote, L46; `remote-page.ts` opens a playground of one in a spec), `libraries.spec.ts` (packages with a site's own libraries, L61), `long-print.ts` (a print longer than one message, a step of each runner's spec), `module-sources/` |
| `docs/` | `plan.md`, `guide.md`, `logo/` (the marks, drawn by Paidia's `docs/logo/make.py --all`) |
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
| `nix fmt` | format everything (a hook formats each edited file) |
| `paidia check <dir>` | the framework's command, from its npm package: check a built language package |
| `e2e [file]` | Playwright in three browsers on the built playgrounds directory (with the specs' own packages, `.#e2e-playgrounds`) and the framework's harness |
| `nix build .#<id>` | one built package (checks: `<id>-conformance`, `<id>-examples`, and the language's own) |
| `nix build .#site` | the demo site |
| `cache-push` | push the packages, and the parts that one with libraries is built from (`checks.cache-parts`, L65), to the Cachix cache (L7): the author's to run; it asks. `--list` prints the paths and sizes, and uploads nothing |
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
