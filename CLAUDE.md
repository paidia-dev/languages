@AGENTS.md

## Claude Code

- **Rules** in `.claude/rules/` load when you read or edit a matching file: `writing.md`
  (every Markdown file), `nix.md`, `typescript.md`, `licences.md` (what may be bundled),
  `claude-infra.md` (this setup).
- **Hooks** (`.claude/settings.json`): each edited file is formatted with treefmt; commands
  that reach outside the machine (push, bookmarks, deploys) ask first. The machine adds its
  own jj hooks (snapshot before nix, signing, git-write guard).
- **Memory** is Claude Code's auto memory; its directory is set per machine in
  `.claude/settings.local.json` (not committed).
- **Before ending a turn with changes:** `check` passed, the work committed in themes, and
  every text the change made wrong updated.
