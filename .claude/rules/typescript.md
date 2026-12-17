---
paths:
  - "languages/**"
  - "tests/**"
  - "*.ts"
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
- **Few dependencies.** Each new npm package is a decision: say why in the commit, and keep
  `.npmrc`'s 14-day age gate. Nix installs `node_modules`; `npm install`
  only updates the lock. Until 2027-01-15 a version released before 2027 is exempt
  from the gate (`before=` in `.npmrc`, the author's temporary exception); a 2027
  release still needs its two weeks or the author's agreement. The exception and
  this note end on 2027-01-15.
- **Before committing:** `tests`, `lint` (Biome, then `tsc`), and `check` for the full gate.
