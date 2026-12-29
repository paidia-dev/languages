---
paths:
  - "**/*.md"
  - "package.json"
---

# Writing for people, and for models

The author's standing instruction (2026-11-30). It covers every text a person reads: README,
`docs/`, code comments, module headers, commit messages, error messages, UI strings.

## For people

- **Write for somebody who meets this today.** They are bright and in a hurry. Introduce a term where it is
  first needed, in half a sentence, or link to it. Use one word for one thing on every page, and a common word
  instead of one of the project's own.
- **Plain, whole sentences.** One thought each, common words, mostly under 25 words. Keep the words that join
  thoughts: because, so, but, if. Plain is not terse: a sentence that must be read twice is too full or too
  short. No brackets inside brackets, no chain of clauses with colons and semicolons.
- **Order for the reader.** What it is, then the common case with an example to copy, then what it means, then the
  options, then the rare cases, then reasons and history. Headings name the reader's task or thing.
- **One kind of page at a time:** a way to follow, an answer to "how do I …", a reference to look something up in,
  or an explanation. The first screen says who the page is for and what they find in it.
- **Examples run as they stand.** Show an example for each use that a reader would copy.
- **A table's cell holds a phrase,** a paragraph about five lines. Parallel things go in a list or a table.
- **No narration and no filler.** State what holds, not how it came to be. No introduction that repeats the
  heading, no summary that repeats the text, no praise. A reason is one short clause where it helps the reader
  decide; the weighing goes into `docs/plan.md`, and a page for a site's author cites no decision.
- **Current.** A change that makes a text wrong fixes it in the same commit (the author's standing instruction,
  2026-12-04): wrong guidance reads exactly like right guidance. After a feature, and before a release, read the
  pages it touches against the code.
- **Public.** This repository is public. Name the author's other projects only if they are public repositories meant
  for anyone to use. Never name their sites, private projects, people, a local path (`~/…`), or a particular
  conversation. Describe a consumer by its kind ("a static site that adds `X-Frame-Options: DENY`"). Notes on
  one consumer go in `private/` (git-ignored).

A code comment says what the code does and why, where the code alone does not. It does not describe the change
that introduced it.

## Texts that repeat a list

A change to one of these updates every place that lists it. `rg` finds the rest.

| What changed | Where it is listed |
|---|---|
| A language added, renamed or dropped | `docs/guide.md`, "In this repository": its table is the whole list; and AGENTS.md's layout where the directory has another name |
| A file that the languages share, added | the table in `.claude/rules/typescript.md` |
| A title of an output, option, value, parameter, part or group, added or changed | `languages/titles.json` (`checks.titles`), by `docs/guide.md` ("Titles in other languages") |
| What the repository takes from the framework | `docs/plan.md` L1, `AGENTS.md`, README ("Development"), the framework's D72 |
| How a language is built or wired in | `docs/guide.md` ("In this repository"), `.claude/rules/nix.md` |
| A flake input, or where one is declared | `flake.nix` or `nix/inputs/flake.nix` (the header comments), README ("Development"), AGENTS.md (layout), `.claude/rules/nix.md` |
| The npm packages, their versions or how they are published | `docs/npm.md`, README ("With npm"), the README each package gets (`npm/package.ts`), the head of `.github/workflows/release.yml` |
| A rule of `.claude/rules/` added, or its area moved | AGENTS.md ("Rules by area") |
| Commands, layout, tools | AGENTS.md's tables, README ("Development"), `modules/dev/devshell.nix`'s menu |

## Until the first release

A sentence that is true only while nothing is published to npm stands between
`<!-- unpublished -->` and `<!-- /unpublished -->`: a paragraph with each marker on a line of its own,
or a sentence with the first marker right after the word before it, never at the start of a line. It
stands only in README, `AGENTS.md` or `docs/`, not in `docs/plan.md`. The text around it is true without it.
`npm-release` takes them all out, and `npm/release.test.ts` fails with one left once `npm/releases.json`
names a release.

## For models

`AGENTS.md`, `CLAUDE.md`, `.claude/rules/`. All of the above holds, and:

- **Only what a model cannot find by itself, or would not look for:** commands with what they cost, rules, traps,
  decisions that the code does not show. Point to a page or a table instead of repeating it.
- **Say what to do, so that it can be checked:** "Run `check` before the work is done", not "test well". Give the
  reason where it lets a model judge a case that the rule does not name. No capitals and no "IMPORTANT": a rule that
  is not followed is too long, in the wrong place, or belongs in a hook.
- **One place for each rule,** and no two that disagree: a model picks one of them.
- **The narrowest place that works** (`.claude/rules/claude-infra.md`): what every session needs in `AGENTS.md`,
  under 200 lines; one area's conventions in a rule with narrow `paths`; a procedure in a skill; what must hold
  whatever a model decides in a hook.
- **Try it.** After a larger change give a fresh agent a real task with these texts alone, and mend where it went
  wrong or had to guess.
- **Checked against the tool's current documentation** (code.claude.com for Claude Code, agents.md),
  with the date, when a file is created or its mechanism changes.
