---
paths:
  - "languages/**"
  - "tests/**"
  - "npm/**"
  - "*.ts"
  - "**/package.json"
  - "**/.npmrc"
---

# TypeScript

- **Strict, erasable TypeScript.** `tsconfig.json` sets `strict`, `exactOptionalPropertyTypes`,
  `noUncheckedIndexedAccess` and `erasableSyntaxOnly`: no enums, namespaces or parameter
  properties. Node runs the files directly (type stripping), so imports name the `.ts` file.
- **The framework is npm packages.** Import `@paidia/worker` and
  `@paidia/protocol` in a worker (it may import nothing else of the framework), and
  `@paidia/core/conformance`, `/highlight` and `/testing` in a check or test; never a file path into
  the package (its layout is not an interface), and run its scripts as the `paidia` command. Validate untrusted data with the protocol's validators
  (`@paidia/protocol`), never zod.
- **Tests sit beside the code** as `*.test.ts` (Vitest, fast-check for properties). A
  worker's parsing or protocol handling gets a test of what it accepts and what it refuses.
- **Few dependencies.** Say in the commit why a new npm package is worth it, and keep
  `.npmrc`'s 14-day age gate. Nix installs `node_modules`; `npm install`
  only updates the lock. Until 2027-01-15 a version released before 2027 is exempt
  from the gate (`before=` in `.npmrc`, the author's temporary exception); a 2027
  release still needs its two weeks or the author's agreement. The exception and
  this note end on 2027-01-15.
- **A worker's Nix module names each shared file it imports,** in its `files`. A missing one fails the workers'
  build, not `lint` or `tests`.

## What the languages share

Look here before you write a helper. All are in `languages/`, and each header says how to use the file.

| You need | File |
|---|---|
| an item to show: a table, a note, code | `show.ts` |
| the words of a picture, for whoever does not see it | `described.ts`. They are the item's `text`. Beside a picture stands only what it does not show |
| a chart that a package draws itself: bars, an axis, letters with their width | `chart.ts` |
| the parts of a picture that lead to the text | `areas.ts` |
| the sentence that says how a program ended, or that it has no input | `ended.ts`. The page itself says "Nothing to show." for a run that gave nothing |
| places counted in bytes of UTF-8 as LSP positions | `text.ts` |
| columns counted in characters (code points) as LSP's, and back | `columns.ts` |
| the text of a definition in a language's library, for the page | `library-text.ts` |
| a hover or a definition without a compiler | `own-names.ts` |
| symbols that the reader types by name (Agda, Lean, Rzk) | `symbols.ts`, run in the build by `modules/languages/_symbols.nix` |
| completion of class names (Java, Scala) | `class-names.ts`, listed in the build by `class-names-gen.ts` |
| to stand in front of a language server that is not ours | `native-server.ts`, `answers.ts` |
| WASI for a compiler, an interpreter or the reader's program | `wasi.ts` |
| to compile the reader's program to WebAssembly on each run | `program-module.ts` |
| a command of Emscripten's in a worker for one run | `command.ts`, `command-worker.ts` |
| a worker started by a worker; how often it posts what it prints | `nested.ts`, `gather.ts` |
| a script of js_of_ocaml or wasm_of_ocaml loaded again | `ocaml-script.ts` |
| the timers of a program compiled to JavaScript | `timers.ts` |
| one run, asked for by several outputs at once | `shared-run.ts` |
| an output asked for after the run, which shows what that run left | `last-run.ts` |
| the steps of a program, for an interpreter that says where it is; those with variables, statement by statement | `trace.ts`, `frames.ts` |
| the steps of an assembly program (its registers and stack, its memory, its numbers), an assembler's warnings, tests in assembly | `steps.ts`, `steps-memory.ts`, `steps-values.ts`, `assembled.ts`, `expectations.ts` |
| the verdicts of a page's tests | `checks.ts` |
| the check of a language with sessions | `sessions.ts` |
| what is wrong in a file beside the code | `beside.ts` |
| a site's own libraries, their licences, many small files in one | `libraries.ts`, `libraries-build.ts`, `licences.ts`, `pack.ts` |
| a rule of a vendored grammar changed or added | `grammar-rules.ts` |
| the titles of outputs and options in 27 languages | `titles.json` |

`outdated.ts` and `cache-parts.ts` are the code of two commands. A `*.check.ts` there checks one thing in every language that has it: input, files, tests, long prints,
libraries. Add a new language to those that apply.
