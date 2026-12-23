#!/usr/bin/env python3
"""PreToolUse(Bash): ask before a command that reaches outside this machine.


The ask rules in settings.json catch `jj git push`, the bookmark changes,
`wrangler deploy` and `deploy` written plainly, from the start of a command.
They do not see past a global flag (`jj --ignore-working-copy git push`,
`jj -R . b m`) or into short flags run together (`gh api -iXDELETE`), nor into `nix develop -c`, `nix run .#wrangler -- deploy`,
`bash -c`, `env`, `xargs`, `$( )` or backticks. This hook resolves every
command a line runs with the resolver of the machine's git guard,
`claude-jj-guard` (`commands()`, `nix_run()` and `shell_reads_stdin()`),
loaded from the command on PATH, and answers "ask" for:

- `jj git push` and every `jj bookmark` (`jj b`) subcommand but `list`,
  whatever global options come first;
- any jj command with `--config`, `--config-file` or `--tool`, which can make
  jj run any program (an editor, a diff tool, a signing command), and
  `jj config set` and `jj config edit`, which make that power persist;
- every `wrangler` command but the read-only ones (`dev`, `types`,
  `whoami`, `tail`, `--version`, `-v`, `--help`, `deployments list`,
  `versions list`, `versions view`), past global options and their values
  (`-e dev deploy` deploys): the others can change the account;
- `gh api` with a method, a field or a body (`-X`, `-f`, `-F`, `--input`, their
  long forms), however it is spelled and wherever it stands: those can write
  to GitHub, and `gh api` without them only reads;
- a shell that reads its script from stdin (`... | sh`, `bash <<< ...`,
  `sh -s`, `zsh < file`), which no guard can see;
- `deploy`, the conventional name of a deploy command (this repo has none
  yet, and gets this guard for when it does);
- `cache-push` and every `cachix` command but `--help` and `--version`: they
  upload to the public binary cache or change the machine's Nix and Cachix
  configuration;
- `nix run` of the flake's or nixpkgs' `wrangler`, `deploy`, `cachix`, `gh`
  or `jj` (nixpkgs' `jujutsu`), judged on the arguments nix passes it: the
  words after the installable and after `--` (the resolver's `nix_run()`).

An "ask" puts the decision in front of the user; it never denies. Reads the
hook payload on stdin; always exits 0. An unreadable payload, or one that is
not a Bash command, is allowed. Any exception while judging a command (no
resolver found, a bug in it) asks: an ask-only hook gains nothing by failing
open. test_hooks.py beside it pins the cases; the `claude-hooks` flake check
runs it.
"""

import importlib.machinery
import importlib.util
import json
import pathlib
import re
import shutil
import sys

sys.dont_write_bytecode = True

# jj's global options that take a value (`jj help`, jj 0.46).
JJ_VALUE_OPTIONS = {
    "-R",
    "--repository",
    "--at-op",
    "--at-operation",
    "--color",
    "--config",
    "--config-file",
}
JJ_RUNS_PROGRAMS = ("--config", "--config-file", "--tool")
BOOKMARK_READ_ONLY = {"list", "l"}
# The config subcommands that write a config file: what they write lasts.
CONFIG_WRITES = {"set", "edit"}

WRANGLER_READ_ONLY = {"dev", "types", "whoami", "tail"}
WRANGLER_READ_ONLY_PAIRS = {("deployments", "list"), ("versions", "list"), ("versions", "view")}
WRANGLER_INFO_FLAGS = {"--version", "-v", "--help"}
# Wrangler's global options that take a value (`wrangler --help`, 4.x).
WRANGLER_VALUE_OPTIONS = {"-e", "--env", "-c", "--config", "--cwd", "--env-file"}

# `gh api`'s options (`gh api --help`, gh 2.107): those that set the method or
# send parameters or a body, and the other ones that take a value.
GH_API_WRITES = {"-X", "--method", "-f", "--raw-field", "-F", "--field", "--input"}
GH_API_VALUE_OPTIONS = {
    "-H",
    "--header",
    "-p",
    "--preview",
    "-q",
    "--jq",
    "-t",
    "--template",
    "--cache",
    "--hostname",
}

# What `nix run` can start that this hook judges, by the installable's name,
# and the programs nixpkgs ships under another package name.
NIX_RUN_PROGRAMS = {"wrangler", "deploy", "jj", "gh", "cachix", "cache-push"}
CACHIX_INFO_FLAGS = {"--help", "-h", "--version", "-V"}
NIX_PACKAGE_PROGRAMS = {"jujutsu": "jj"}


def resolver_path():
    """The machine's git guard, the file the resolver comes from, or None."""
    found = shutil.which("claude-jj-guard")
    return pathlib.Path(found) if found else None


def load_resolver():
    path = resolver_path()
    if path is None:
        raise FileNotFoundError("no claude-jj-guard on PATH")
    # The installed command has no .py suffix, so name the loader outright.
    loader = importlib.machinery.SourceFileLoader("claude_jj_guard", str(path))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


def words_of(args, value_options):
    """The non-option words of `args`, past options and their values."""
    words, j = [], 0
    while j < len(args):
        token = args[j]
        if token == "--":
            words += args[j + 1 :]
            break
        if token.startswith("-"):
            j += 2 if token in value_options else 1
            continue
        words.append(token)
        j += 1
    return words


def jj_reason(args):
    for token in args:
        name = token.split("=", 1)[0]
        if name in JJ_RUNS_PROGRAMS:
            return f"`jj {name}` can make jj run any program"
    words = words_of(args, JJ_VALUE_OPTIONS)
    if words[:2] == ["git", "push"]:
        return "`jj git push` publishes commits"
    if words[:1] == ["config"] and len(words) > 1 and words[1] in CONFIG_WRITES:
        return f"`jj config {words[1]}` writes a config that can make jj run any program, for good"
    if words[:1] in (["bookmark"], ["b"]) and len(words) > 1 and words[1] not in BOOKMARK_READ_ONLY:
        return f"`jj {words[0]} {words[1]}` changes a bookmark"
    return None


def wrangler_reason(args):
    words = words_of(args, WRANGLER_VALUE_OPTIONS)
    if not words and args and all(a in WRANGLER_INFO_FLAGS for a in args):
        return None
    if words[:1] and words[0] in WRANGLER_READ_ONLY:
        return None
    if tuple(words[:2]) in WRANGLER_READ_ONLY_PAIRS:
        return None
    shown = " ".join(words[:2]) or " ".join(args) or "(no command)"
    return f"`wrangler {shown}` is not one of Wrangler's read-only commands"


def gh_reason(args):
    """Why `gh api` may write, or None. gh takes options in any order, before
    `api` too, a value apart, attached or after `=`, and short ones together."""
    words, writes, j = [], [], 0
    while j < len(args):
        token = args[j]
        j += 1
        if token == "--":
            words += args[j:]
            break
        if not token.startswith("-") or token == "-":
            words.append(token)
            continue
        if token.startswith("--"):
            name, attached = token.split("=", 1)[0], "=" in token
            options = [(name, attached)]
        else:
            letters = token[1:]
            options = [("-" + c, i + 1 < len(letters)) for i, c in enumerate(letters)]
        for name, attached in options:
            if name in GH_API_WRITES:
                writes.append(name)
            if name in GH_API_WRITES or name in GH_API_VALUE_OPTIONS:
                # Its value is the rest of this token, or the next one.
                j += 0 if attached else 1
                break
            if name == "-=":
                break
    if words[:1] == ["api"] and writes:
        return f"`gh api {writes[0]}` can write to GitHub"
    return None


def reason_for(program, args, guard):
    if guard.shell_reads_stdin(program, args):
        return f"`{program}` reads its script from stdin, where no guard can read it"
    if program == "jj":
        return jj_reason(args)
    if program == "wrangler":
        return wrangler_reason(args)
    if program == "gh":
        return gh_reason(args)
    if program == "deploy":
        return "`deploy` publishes a demo or the landing page"
    if program == "cache-push":
        return "`cache-push` uploads to the public binary cache"
    if program == "cachix" and not (len(args) == 1 and args[0] in CACHIX_INFO_FLAGS):
        return "`cachix` uploads to the binary cache or changes the Nix and Cachix configuration"
    run = guard.nix_run(args) if program == "nix" else None
    if run:
        installable, after = run
        name = re.split(r"[#/.]", installable)[-1]
        name = NIX_PACKAGE_PROGRAMS.get(name, name)
        if name in NIX_RUN_PROGRAMS:
            return reason_for(name, after, guard)
    return None


COARSE = re.compile(
    r"(?<![\w./-])(jj\s.*\bgit\s+push|jj\s.*\b(bookmark|b)\s+(?!l(ist)?\b)\w|gh\s.*\s(?:-[a-zA-Z]*[XfF]|--(?:method|field|raw-field|input))\S*|wrangler|deploy|cachix|cache-push)(?![\w./-])"
)


def verdict(command, guard):
    found = guard.commands(command)
    if found is None:
        # Unbalanced quotes: the resolver gives up, so a coarse scan.
        if COARSE.search(command):
            return "a command that may reach outside this machine (it could not be parsed)"
        return None
    for program, args in found:
        reason = reason_for(program, args, guard)
        if reason:
            return reason
    return None


def main():
    try:
        payload = json.load(sys.stdin)
        command = payload.get("tool_input", {}).get("command")
        if payload.get("tool_name") != "Bash" or not isinstance(command, str):
            return 0
    except Exception:
        return 0
    try:
        reason = verdict(command, load_resolver())
    except Exception as error:
        coarse = "it may reach outside this machine" if COARSE.search(command) else "it was not judged"
        reason = f"outward-guard.py could not check this command ({type(error).__name__}: {error}), and {coarse}"
    if not reason:
        return 0
    json.dump(
        {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "ask",
                "permissionDecisionReason": f"{reason}: the user decides (outward-guard.py).",
            }
        },
        sys.stdout,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
