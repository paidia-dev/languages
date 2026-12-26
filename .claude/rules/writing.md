---
paths:
  - "**/*.md"
  - "package.json"
---

# Writing for people, and for LLMs

The author's standing instruction (2026-11-30). It covers every text a person reads: README,
`docs/`, code comments, module headers, commit messages, error messages, UI strings.

## For people

- **Concise and plain.** Short sentences. Common words. One idea per sentence.
- **Self-contained.** A reader with no context understands it. Define a term on first use, or
  link to where it is defined.
- **No narration.** State what a thing is and does, not the story of how it came to be.
  Not "so that…", "which is why…", "we then…", "as it turns out…". Reasons go in one short
  clause or a "Why:" line, not in prose.
- **Ordered for the reader.** What it is, then how to use it, then details, then reasons
  and history. Most important first. Group related points; use headings, lists and tables.
- **Concrete.** Commands to copy, paths to open, examples to run.
- **No filler.** No introductions that repeat the heading, no summaries that repeat the text.
- **Current.** A change that makes a text wrong fixes it in the same commit. Wrong guidance
  reads exactly like right guidance. The author's standing instruction (2026-11-30, made
  explicit 2026-12-04): the docs for people and for agents are always up to date.

## Texts that repeat a list

A change to one of these updates every place that lists it. `rg` finds the rest.

| What changed | Where it is listed |
|---|---|
| A language added, renamed or dropped | README's table of languages, and its table of input where the run takes some; `docs/guide.md`'s list of routes (the first and the last are checked by `checks.docs-languages`); `docs/plan.md` §1; `modules/flake-module.nix`'s id list; `npm/sizes.json` (`checks.npm`). No other text lists them |
| A title of an output, option, value, part or group, added or changed | `languages/titles.json` (`checks.titles`), by `docs/guide.md` ("Titles in other languages") |
| What the repository takes from the framework | `docs/plan.md` L1, `AGENTS.md`, README ("Development"), the framework's D72 |
| How a language is built or wired in | `docs/guide.md` ("In this repository"), `.claude/rules/nix.md` |
| A flake input, or where one is declared | `flake.nix` or `nix/inputs/flake.nix` (the header comments), README ("Development"), AGENTS.md (layout), `.claude/rules/nix.md` |
| The npm packages, their versions or how they are published | `docs/npm.md`, README ("With npm"), the README each package gets (`npm/package.ts`), the head of `.github/workflows/release.yml` |
| Commands, layout, tools | AGENTS.md's tables, README ("Development"), `modules/dev/devshell.nix`'s menu |
- **Public.** This repository is public. A file or commit message may name the author's other
  projects only if they are public repositories meant for anyone to use (a public library
  this one builds on); never their sites, private projects, people, a local path (`~/…`), or
  a particular conversation. Describe a consumer by its kind ("a static site that adds
  `X-Frame-Options: DENY`"), not its name. Consumer-specific notes go in `private/`
  (git-ignored).

Code comments say what the code does and why, where the code alone does not. They do not
describe the change that introduced them.

## Until the first release

A sentence that is true only while nothing is published to npm stands between
`<!-- unpublished -->` and `<!-- /unpublished -->`: a paragraph with each marker on a line of its own,
or a sentence with the first marker right after the word before it, never at the start of a line. It
stands only in README, `AGENTS.md` or `docs/`, not in `docs/plan.md`. The text around it is true without it.
`npm-release` takes them all out, and `npm/release.test.ts` fails with one left once `npm/releases.json`
names a release.

## For LLMs

`AGENTS.md`, `CLAUDE.md`, `.claude/rules/`, `.claude/skills/`:

- **Imperative and specific.** "Run `check` before committing", not "it is good to check".
- **Only what an agent cannot find out itself.** No restating the code or the docs; point to
  them.
- **The cheapest place that works.** Always-needed facts in `AGENTS.md` (keep it under 200
  lines); area conventions in a path-scoped rule; procedures in a skill; anything that must
  hold whatever the agent decides in a hook (`.claude/rules/claude-infra.md`).
- **Checked against the current docs** of the tool (code.claude.com for Claude Code,
  agents.md, llmstxt.org), with the date, when a file is created or its mechanism changes.
- The same rules for people apply: plain, ordered, current.
