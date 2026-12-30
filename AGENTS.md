# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-12-27). Area conventions go in .claude/rules/. Block comments like this one are stripped
before an agent sees the file. -->

## What this is

**languages** is the ready-made language packages for **Paidia**, the framework that runs code playgrounds in
the reader's browser (`github.com/paidia-dev/paidia`). README lists them. Each is a package (a manifest, a
TextMate grammar, workers that speak LSP plus `playground/*` methods), built with Nix from the upstream project,
with its checks, and a flake module that puts them on a site. `site/` is a demo site on them.

The framework owns the protocol, the sandbox, the element, the Nix library, the conformance kit and their
documents. This repository takes it in two ways: the flake input `paidia`, and its npm packages, installed from
the store (L9, L10).

- `docs/guide.md`: how to add a language here, how to move one to a new version, and every file that they touch. The framework's `docs/guide.md` is
  the way to a package, its `docs/protocol.md` the protocol. The version in use here lies where this prints:
  `nix eval --impure --raw --expr '(builtins.getFlake (toString ./.)).inputs.paidia.outPath'`.
- `docs/plan.md`: this repository's decisions (L1, L2, …). A name such as D72 is a decision of the framework, its
  file `docs/decisions/D72.md` there; the languages' first ones are among them (D22 to D31, D37, D42 to D48).

## How to work here

1. **Read before you change:** the file's header, the decisions it cites, the rule of its area ("Rules by area"
   below). Before a change of structure read the framework's decisions on it too. `docs/plan.md` is very long: search it (`rg -n '\bLua\b' docs/plan.md`) and read the sections that name your
   language. Look first whether what is asked for exists already, here or in the framework, and say so if it does, or if
   the request rests on something untrue.
2. **Prove the change as you go:** `tests <file>` for TypeScript; for a package `nix build .#<id>` and its checks
   (`nix build .#checks.x86_64-linux.<id>-conformance -L`; its Nix module names the others). Where a browser decides the
   outcome: `e2e tests/<id>.spec.ts`, with `--project chromium` for one browser. The first `e2e` builds every language and
   the remote's engines (4 GiB), which takes long.
3. **Fix every text the change makes wrong, in the same commit:** README, `docs/`, comments, module headers, this
   file, rules. Find them with `rg <name>`, not from memory; `.claude/rules/writing.md` lists the texts that repeat
   a list.
4. **Before a commit** run `nix fmt`, `lint` and `tests`.
5. **Before the work is done** run `check` once, in the background. It is quick where little changed and takes
   long where a toolchain is built again. Judge it by its own exit code, never through a pipe.
6. **Report** what changed, what you ran with its result, and what you left.

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: Subject" PATHS…`, one
   theme per commit. The area is a language's id (`c, cpp:` for two) or a part of the repository (`flake`, `tests`,
   `npm`, `docs`). Never `jj new -m`. A machine-wide hook signs commits.
2. **Never push, move a bookmark, publish or deploy** unless the author asks in this
   session. The remote is `git@github.com:paidia-dev/languages.git`. `cache-push` is the author's to run.
3. **This repository is public.** In a tracked file or a commit message, name the author's other projects only
   if they are public repositories meant for anyone to use (a flake input, say). Never name their
   sites, private projects, people, a local path, or a particular conversation; state a standing decision in its
   own terms. Notes for the projects that use this one go in `private/` (git-ignored). Change nothing outside
   this repository.
4. **Work through the plan without asking** (the author, 2026-11-30). Take its next step
   and any fix-up as soon as it is ready. Choose the best current, idiomatic solution; research when unsure; record
   each decision in `docs/plan.md`, under the next free number, with its date and reason. Ask only before reversing a decision the author made,
   or an outward action they have not asked for in the session.
5. **Containment is not negotiable:** a package never needs `allow-same-origin` beside `allow-scripts`, a network,
   or a run without the reader's action (the framework's D5). A page's policy is strict and sent as a header: no
   `style` attributes, inline scripts only by hash, never `'unsafe-eval'` or `'wasm-unsafe-eval'` (these only in the
   sandbox frame's own).
6. **Latest standard.** Each language defaults to its newest edition or standard.
7. **Licence: MIT OR Apache-2.0** for this repository's own code, 0BSD for `templates/`, which people copy (L96). A bundled toolchain keeps its own licences, and
   a package's `license` reads `(MIT OR Apache-2.0) AND <the toolchain's>`. A file derived from another project (a
   patch of its source, a vendored file) keeps that project's licence, noted in `REUSE.toml` and beside it. Before
   you add a dependency, a vendored file or a toolchain, read `.claude/rules/licences.md`: it lists what is
   allowed. Anything else: ask first.
8. **No backend or port of our own** (the author, 2026-12-21; L47). A package reaches the browser by a build or a
   compiler backend that exists and that others maintain. Without one the language stays out, or runs native on a
   remote. A small patch is fine where a build would otherwise not work. Ask before a large one (some hundred
   lines). The author allowed four on 2026-12-22, each for what is named here and no more: the waits and locks of .NET
   on one thread (L53, about 450 lines), mends to TeaVM's class library for Java (L38, about 480), the command and the
   stand-ins around Nix's own evaluator (L44, about 890), and the checks that a Fortran program gets in Flang's own form
   (L54, about 380).

## Rules by area

`.claude/rules/` holds each area's conventions. Claude Code loads a rule when you open a file it covers; with
another tool, read it before you change one.

| Rule | Covers |
|---|---|
| `typescript.md` | workers, checks and tests; the files that all languages share |
| `nix.md` | the flake's modules and how a language is built |
| `licences.md` | what a dependency, a vendored file and a toolchain may be under |
| `writing.md` | every text a person or a model reads |
| `claude-infra.md` | this file, the rules, the skill, the hooks |

To move toolchains and dependencies to newer versions, follow the skill `.claude/skills/update-languages/SKILL.md`.

## Layout

What one file holds is in its header comment.

| Path | What |
|---|---|
| `languages/<id>/` | one language's sources: workers, grammar, examples, checks. The directory has another name for `c` and `cpp` (`cc`), `css` (`html`), `riscv` and `mips` (`mars`), `openqasm` and `qsharp` (`qdk`), `x86-64-gas` (`x86-64`) and the five logic packages (`logic`). `languages/_remote/` holds what the workers on a remote share. The files beside the directories are shared by all (`.claude/rules/typescript.md` lists them) |
| `modules/` | the flake, one concern per module. The files directly in it need only nixpkgs, flake-parts and the framework; the two directories below are the partition `full` |
| `modules/languages/` | each language's Nix module, under the same name, with its helpers under `_<name>/`; the files that start with `_` are shared |
| `modules/dev/` | the dev shell, the formatter, the checks, the site, the browser tests |
| `nix/inputs/` | the partition's inputs and their lock |
| `site/` | the demo site: Astro, on the framework's npm package |
| `templates/site/` | the template of `nix flake init -t github:paidia-dev/languages`: a site to copy, with a flake of its own. `checks.site-template` builds it. 0BSD |
| `tests/` | the browser tests: a spec for each language, under its id or its directory's name, and what they share. A spec asks what a browser decides; the rest is checked under Node.js (L94) |
| `npm/` | the npm packages `@paidia/lang-<id>`: their contents, checks, sizes and release (`docs/npm.md`) |
| `docs/` | for a site's author `languages.md` (an entry for each language) and `nix.md`; for whoever works here `guide.md`, `npm.md` and `plan.md`; `logo/`, drawn by Paidia's `docs/logo/make.py --all` |
| `.github/workflows/release.yml` | publishes the npm packages on a tag that the author pushes |
| `LICENSES/`, `REUSE.toml`, `SECURITY.md` | the licence texts, the licence of each path that is not this repository's own, how a security hole is reported |
| `.paidia-core`, `.paidia-protocol`, `.paidia-worker` | git-ignored links to the framework's npm packages (`nix build paidia#npm-core --out-link .paidia-core`, the same with `npm-protocol` and `npm-worker`; in `site/` also `npm-astro`); only the npm lock needs them |

## Commands

Run them inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists its own.
`<command> [file]` runs that file alone.

| Command | Does |
|---|---|
| `tests [file]` | the unit tests (Vitest) |
| `lint` | Biome, then `tsc` |
| `nix fmt` | format everything; a hook formats each file you edit |
| `nix build .#<id>` | one language's package; `.#site` the demo site |
| `paidia check <dir>` | the framework's check of a built package |
| `e2e [file]` | Playwright in three browsers, on the built languages |
| `check` | every flake check: the gate |
| `outdated [<language or toolchain>…]` | for each toolchain the version here and the newest one; it changes nothing (L77) |
| `up` | update both locks and commit them with jj. `nix flake update paidia` moves the framework alone; if its packages' dependencies changed, follow `docs/guide.md`, "Move Paidia to a new version" |
| `nix build .#npm-<id>`, `.#npm-packages`, `.#npm-tarballs` | one npm package, all of them, their archives. `npm-release` and `npm-staged` are the author's (`docs/npm.md`) |
| `cache-push --list` | what the author's `cache-push` would upload to the binary cache (L7). It uploads nothing, but a hook asks first |
| `python3 .claude/hooks/test_hooks.py` | test this repository's agent hooks |

## Status

Every language in README's table is built and checked in three browsers; Scala in two, as WebKit runs it too
slowly (L30), and an animation of Python with Manim in Chromium alone, as the others have no WebGPU there
(L171). Lean and `rocq-server` run native on a remote only (L23, L46) and have no page on the site. The npm
packages are built and checked; `npm/releases.json` names the published ones. Nothing further is planned;
fix-ups come as consuming sites report them.
