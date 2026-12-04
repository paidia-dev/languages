# The `claude-hooks' check: runs .claude/hooks/test_hooks.py, which pins this
# repo's own Claude Code hooks in .claude/hooks (that the format hook acts on
# exactly the right files, that outward-guard.py asks when it cannot judge,
# that both fail open on a malformed payload) and checks that settings.json
# registers each one, and the machine's claude-jj-worktree, and keeps the
# deny and ask rules, the `jj bookmark' ones read off the pinned jj's help.
# Nothing else runs these scripts, so a regression would only show as a guard
# that silently stops guarding or starts blocking ordinary commands.
#
# outward-guard.py resolves commands with the machine's `claude-jj-guard'
# (a machine-wide command), which the sandbox has no way
# to reach, so its command cases run only from the dev shell
# (`python3 .claude/hooks/test_hooks.py'); here the suite says it skipped
# them. The other hooks that hold in every jj repo are the machine's too, and
# tested in that flake.
#
# The source is only .claude/hooks and settings.json, so an edit anywhere else
# does not re-run it.
{ lib, ... }:
{
  perSystem =
    { config, pkgs, ... }:
    let
      claude = lib.fileset.toSource {
        root = ../../.claude;
        fileset = lib.fileset.unions [
          ../../.claude/hooks
          ../../.claude/settings.json
        ];
      };
    in
    {
      checks.claude-hooks =
        pkgs.runCommand "check-claude-hooks"
          {
            nativeBuildInputs = [
              pkgs.python3
              pkgs.jujutsu
              config.treefmt.build.wrapper
            ];
            # Nothing may write .pyc files next to a read-only store path.
            PYTHONDONTWRITEBYTECODE = "1";
          }
          ''
            export HOME=$TMPDIR
            python3 ${claude}/hooks/test_hooks.py
            touch $out
          '';
    };
}
