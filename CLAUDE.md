@AGENTS.md

## Claude Code

- **Rules** in `.claude/rules/` load by themselves when you read or edit a file they cover (AGENTS.md,
  "Rules by area"). An edit through `sed` or a script loads none: read the rule first.
- **Skill**: `update-languages` moves Paidia, the toolchains and every dependency to the newest version and adapts what
  is built on them.
- **Hooks** (`.claude/settings.json`): each edited file is formatted with treefmt; commands
  that reach outside the machine (push, bookmarks, deploys) ask first. The machine adds its
  own jj hooks (snapshot before nix, signing, git-write guard).
- **Memory** is Claude Code's auto memory; its directory is set per machine in
  `.claude/settings.local.json` (not committed).
- **Before you say that the work is done:** `check` passed on it, it is committed in themes, and every text that it
  made wrong is mended. If you stop earlier, say what is not committed or not checked.
