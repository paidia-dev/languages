---
paths:
  - ".claude/**"
  - "CLAUDE.md"
  - "AGENTS.md"
---

# The agent setup of this repo

Checked against code.claude.com/docs (memory, skills, settings, hooks, sub-agents) on
2026-11-30; memory, rules and best practices again on 2026-12-27. Recheck a mechanism against the current docs
before changing it, and update the date.

## What goes where

Put each thing in the cheapest place that can carry it.

| Place | Loaded | For |
|---|---|---|
| `AGENTS.md` | every session (via `CLAUDE.md`'s `@AGENTS.md`; other agents read it directly) | what the repo is, hard rules, layout, commands. Under 200 lines. |
| `CLAUDE.md` | every Claude Code session | `@AGENTS.md`, plus what only Claude Code uses |
| `.claude/rules/*.md` with `paths:` | when a matching file is read or edited (Read, Edit, Write, or `cat`/`head` of one file) | one area's conventions |
| `.claude/skills/<name>/SKILL.md` | when invoked, or when relevant | a procedure with steps; under 500 lines |
| `.claude/agents/<name>.md` | when delegated to | a self-contained job with a short answer |
| `.claude/settings.json` + `.claude/hooks/` | on the tool call | what must hold whatever the agent decides |

- A rule broken once belongs in a hook or a permission rule, not more prose.
- Several rules may match one path; all load. Keep each to one area.
- `paths:` is the only frontmatter a rule has.
- A skill takes no name of a built-in command or of its alias (code.claude.com/docs/en/commands): `/update` restarts
  Claude Code. Nor one of the framework's: a session may have both open.

## Hooks

- `format-edits.py` runs treefmt on each edited file; `outward-guard.py` asks before
  push, bookmark changes, deploys, `wrangler` and a `gh api` call that can write.
- Exec form (`command` plus `args: []`), scripts executable, Python 3 standard library only.
- Fail open, except a guard that is sure: then ask or deny.
- Every hook has its cases in `test_hooks.py`, in the same change. The `claude-hooks` flake
  check runs them, and checks `settings.json` still registers every hook and keeps the
  deny and ask rules.
- Machine-wide hooks (jj snapshot, signing, git guard, dev-shell loader) are installed
  outside this repo. Never edit them from here. The one this repo registers itself is
  `claude-jj-worktree`, a machine-wide command.

## Permission rules

- Evaluation is deny, then ask, then allow. An allow cannot carve an exception out of an ask.
- Space form: `Bash(cmd sub *)`. A rule matches from the start of a command; it does not see
  through `nix develop -c` or `bash -c`. Never allow such wrappers broadly.
- `settings.local.json` (not committed) holds personal grants.

## Keep it current

When the repo changes shape (a new directory, kind of check or command), update
`AGENTS.md`, and the matching rule in the same commit. Stale guidance reads exactly
like current guidance. `/doctor prompt-audit` lists stale or contradictory instructions.
