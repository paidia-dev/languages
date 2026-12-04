#!/usr/bin/env python3
"""PostToolUse(Edit|Write): run treefmt on the file just written.

`nix flake check` carries treefmt-nix's `treefmt` check, which fails on any
unformatted file: a mis-indented line found there is a slow, dull way to
find out. This hook formats the one
file that was just written, so an unformatted file should not reach the gate.

The file goes to treefmt as it is configured in modules/dev/treefmt.nix, which
decides whether any formatter covers it; this hook keeps no list of file
types, so a formatter added there (Biome, rustfmt) applies here at once.
treefmt comes from PATH when the session runs inside the dev shell, which
needs no evaluation; otherwise `nix fmt --` evaluates the flake first. Only
files inside the flake (the nearest directory above the session's cwd that
holds flake.nix) are passed on: a memory or scratchpad file is none of its
business.

When treefmt rewrites the file, the hook says so in `additionalContext`: the
copy Claude just wrote is then stale, and a later edit against the
pre-format text would fail confusingly.

Fails open: no payload, no formatter or a formatter error exits 0 silently.
A convenience must never wedge editing. test_hooks.py beside it pins the
cases.
"""

import json
import os
import pathlib
import shutil
import subprocess
import sys


def flake_root(start):
    """The nearest directory at or above `start` that holds flake.nix."""
    for directory in (start, *start.parents):
        if (directory / "flake.nix").is_file():
            return directory
    return None


def main():
    try:
        payload = json.load(sys.stdin)
        raw = payload.get("tool_input", {}).get("file_path")
        cwd = payload.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or "."
        if not isinstance(raw, str) or not raw:
            return 0

        path = pathlib.Path(raw).resolve()
        root = flake_root(pathlib.Path(cwd).resolve())
        if root is None or not path.is_file() or not path.is_relative_to(root):
            return 0

        formatter = ["treefmt"] if shutil.which("treefmt") else ["nix", "fmt", "--"]
        before = path.read_bytes()
        subprocess.run(
            [*formatter, str(path)],
            cwd=root,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=150,
            check=False,
        )
        if path.read_bytes() == before:
            return 0
        relative = path.relative_to(root)
    except Exception:
        return 0

    json.dump(
        {
            "hookSpecificOutput": {
                "hookEventName": "PostToolUse",
                "additionalContext": (
                    f"treefmt reformatted {relative} on disk, so it no longer matches what "
                    "was just written. Re-read it before editing it again."
                ),
            }
        },
        sys.stdout,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
