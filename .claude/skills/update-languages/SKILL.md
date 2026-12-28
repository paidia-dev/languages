---
name: update-languages
description: Moves everything the language packages are built from to its newest version (Paidia itself, flake inputs, compilers and language servers, npm packages, crates, GitHub Actions) and adapts the patches, workers, checks and documents to it. Use when asked to update, upgrade or bump a language, a toolchain, dependencies or locks, or to say what is outdated.
argument-hint: "[what: a language's id, paidia, nix, npm, … (default: all)]"
---

# Update the languages to the newest versions

What to move: $ARGUMENTS (nothing named: all of it). With a language named, do steps 1 and 2 for it, skip step 3, and stop if it turns out
to need a shared version moved.

It is done when each version is the newest that the rules allow, no patch or workaround is left that the new version makes
needless, `check` passes, and the work is committed.

**These hold throughout:**

- npm, Nix and Cargo write the lock files; never edit one by hand. The age gate in `.npmrc` is npm's: pass no `--before`, `--force` or
  `--legacy-peer-deps`. A toolchain has no such gate.
- If a check fails, find out what the new version changed. Do not loosen it, skip it or raise its time limit. An expected text may change
  only when you can say why the new one is right.
- A package must still need no network, no `allow-same-origin` and no run without the reader (AGENTS.md, "Containment").
- Stop and ask before a backend or port of our own, or a patch of some hundred lines (AGENTS.md, rule 8); before a licence outside
  `.claude/rules/licences.md`; before a language loses something that its entry in `docs/languages.md` promises; before an npm package younger
  than the age gate, for a security fix too; and before a push, a tag, a publication or `cache-push`.

Copy this list into your notes and check it off:

- [ ] 1. The base is green, and the list of what is newer is made.
- [ ] 2. Each version that is held back still has its reason.
- [ ] 3. Paidia, the locks and the npm packages are moved.
- [ ] 4. The toolchains are moved, one at a time, each adapted and checked.
- [ ] 5. `check` passes.
- [ ] 6. The plan and the documents say what holds now. The report is given.

## 1. See what is newer

Work in a workspace with no uncommitted change, on `main`. Run `check` first: what fails now is not the update's doing.
Then ask, all at once; none of these changes anything:

| What | Ask |
|---|---|
| toolchains | `outdated`: a `*` marks each that is behind. With a language's id, that one alone. `?` means that no answer came, and it then exits with 1: ask again |
| what `outdated` leaves out | the commits and versions in `nix/inputs/flake.nix` (`https://github.com/<owner>/<name>/commits/<branch>.atom`); the grammars that `languages/<id>/grammar.ts` takes from Shiki, against their upstream; what is pinned by `hash =` in `modules/languages/` and is no toolchain; the crates in our `Cargo.lock` files with a security fix (`cargo audit`) |
| Paidia and the other flake inputs | `nix flake update --output-lock-file <temporary file>`, and with `--flake ./nix/inputs`: compare each with the lock here |
| npm | `npm outdated`, at the root and in `site/`. It respects the age gate of `.npmrc` |
| Node.js | the framework's `modules/_lib/nodejs.nix`: the same line here (`rg "nodejs(-slim)?_[0-9]"`) |
| actions | `https://github.com/<owner>/<name>/releases.atom`, for each `uses:` in `.github/workflows/`, and in the workflow of `docs/nix.md`, which names major versions (the API allows 60 questions an hour) |

If you were only asked what is outdated, report the list with step 2 and stop.

## 2. Look at what is held back

The reason is in the comment beside an input of `nix/inputs/flake.nix`, at the head of `modules/languages/<id>.nix` or in a file under `_<id>/`,
or in the language's decision in `docs/plan.md`. Look it up again at its source. No reason given means that nothing holds the version: move it.
"Moving it is a decision" means: read what depends on it, then decide and record it. It does not mean: leave it.

`outdated` compares release numbers. For a version that it shows as newer or unmarked, but that is a candidate, a fork or a commit here, look at the
project's releases yourself.

These follow another version and never move alone:

| Version | Follows |
|---|---|
| nixpkgs and flake-parts in `nix/inputs/` | the root's (`checks.partition-pins`) |
| `@playwright/test` | nixpkgs' Playwright, whose browsers it drives |
| `@shikijs/*` | the versions in Paidia's `package.json` |
| `typescript` | stays on 6, the last one in JavaScript (L24). `typescript-7` and `@typescript/typescript-wasip1-wasm` move together |
| `@types/node` | the major of the Node.js used |
| tm-grammars in `modules/languages/_grammar-notice.nix` | the version that Shiki's repository names at the tag of `@shikijs/langs`; the evaluation fails until it moves |
| `nodejs_latest` of each `wasm32-wasi-ghc.nix` | the Node.js used here: nixpkgs' newest can be an alpha |
| `wasm-bindgen` in each `Cargo.lock` | nixpkgs' `wasm-bindgen-cli`; the package's build fails if they differ |
| Clang, C++, Fortran and LLVM IR | one LLVM, `modules/languages/_cc/toolchain.nix` |
| Popcorn and Erlang's OTP | the OTP release that Popcorn's patches are for |

## 3. Move what all languages share

In this order, since each can move something in the next:

1. **Paidia:** `nix flake update paidia`, then `docs/guide.md`, "Move Paidia to a new version". It comes from GitHub, so
   what is not pushed there is not in it. Read its `CHANGES.md`, the files in its `changes/` and its `docs/migrating.md` since the
   commit locked here, and adapt.
2. **The other inputs:** `up` moves both locks and commits them. nixpkgs brings many of the toolchains with it: run `outdated` again.
   Every package is built again. See what fails before you go on: `nix build --no-link --keep-going .#npm-tarballs .#site`, and
   `.#lean .#rocq-server .#checks.<system>.cache-parts`, which are not in those.
   Then look whether nixpkgs now has a version that a module here builds by hand. When Node.js or npm moves, put the store paths of the
   dev shell's into `NODE_STORE` and `NPM_STORE` of `.github/workflows/release.yml` (`npm/release-workflow.test.ts` names them). A new major of Node.js
   drops options (`rg "node --[a-z]" modules languages`) and brings the V8 of newer browsers: a check that fails on an engine's words shows
   what a reader's browser says too, so mend the page and not the check.
3. **npm:** `npm install --save-exact <name>@latest …`, at the root and in `site/`, for all but what the table above holds.
4. **The actions:** the commit of the release's tag, with the version in the comment. The age gate of `.npmrc` holds for them too.

## 4. Move the toolchains, one at a time

First keep the old package to compare with: `nix build .#<id> --out-link <temporary directory>/old`. After the move compare
`nix eval --raw .#<id>.drvPath` with the old one's: if it is the same, there is nothing to build or to check. Then follow `docs/guide.md`, "Move a language to
a new version". It has the steps from the hash to the documents. While you do:

1. **Read the release notes from the version here to the new one**, all in between, at the source. Look for what the browser build,
   the language server and the messages do differently.
2. **Try to drop each patch and workaround.** `rg --files -g "*.patch"` and the module's head list them. A patch that still applies may be needless:
   see whether the project has the change now. That the package builds and passes conformance does not prove it: the language's own checks do.
   A build of the project's own that did not exist before beats ours.
3. **Take the newest edition or standard as the default** (AGENTS.md, "Latest standard"), and offer what the new version can now answer in the
   editor. Examples and templates are written as the language's own documentation writes it today.
   Search the `.expected` files of the examples and checks for the old version.
4. **Look at the limits** in the language's entry in `docs/languages.md`. Each that the new version lifts goes, after a test shows it.
5. **A Rust engine's crates** are in its `Cargo.lock`, under `languages/<id>/`. The module's head says whether the lock is the project's own, to be copied
   from the release, or ours (`cargo update`, with `nix shell nixpkgs#cargo`).
6. **Look at the licences:** the new version may bring another library, or change its own terms (`.claude/rules/licences.md`).
7. **Compare the download:** the sum of `compressed` in `manifest.json` over the files of each worker's first variant, before and after. More than a
   tenth more needs a reason in the commit.

Commit each language on its own. If one does not work after an honest try, put it back, hold it with its reason, and go on.

Languages do not depend on each other, so subagents can each take one, in a workspace of its own. Give each the language's id, this
step, and the rule that it commits nothing outside that language's files. Some compilers take over an hour and most of the memory: run two
such builds at a time at most.

## 5. Prove it

Run `check`. If a fault is the new version's own, hold that version back.

## 6. Write it down

1. `docs/plan.md`: in the decision of each language that changed, a paragraph "**Amended <date>**" with the version, what was dropped, and
   what is held back and why. The decision's older text keeps its versions.
2. The entries, rows and sizes that `docs/guide.md` names in its step "Mend what names the version".
3. Commits: Paidia, the locks and npm in one each, then one for each language. No push.

Report in this form:

- **Moved:** each, from which version to which.
- **Better for readers:** limits that went, answers that came, sizes that changed.
- **Dropped:** patches and workarounds.
- **Held back:** each with its reason and what would free it.
- **For the author:** the push, then `cache-push`, and every question from the rules above.
