"""The licence texts of a Python package's wheels (docs/plan.md L28): `licenses/index.json`.

    python3 -I licences.py write <spec.json> <package-dir>
    python3 -I licences.py check <package-dir>

`write` (when the package is built) maps each licence the wheels add to the files that hold its
text: a wheel's own licence files (in `packages/<wheel>!<path>`, a member of the wheel) or a
notice of `licenses/`. `spec.json` (modules/languages/_python/package.nix) gives the full SPDX expression,
the package's own licences, each wheel's ids and each notice's ids. It fails when a wheel holds
no licence file.

`check` (checks.python-package-licences) reads a built package: every id of the expression but
the package's own has a text, each file it names is there and not empty, and the manifest's
`license` is the expression.
"""

import json
import pathlib
import re
import sys
import zipfile

# A wheel's licence files: those its metadata lists, and any LICENSE or COPYING file it carries.
_LICENCE_FILE = re.compile(r"(^|/)(LICEN[CS]E|COPYING)[^/]*$|\.dist-info/licenses/", re.I)


def _ids(expression):
    return [i for i in re.split(r"\s+AND\s+", expression) if i]


def write(spec_path, out):
    spec = json.loads(pathlib.Path(spec_path).read_text())
    texts = {}
    for wheel, ids in spec["wheels"].items():
        with zipfile.ZipFile(out / "packages" / wheel) as archive:
            files = [n for n in archive.namelist() if _LICENCE_FILE.search(n) and not n.endswith("/")]
        if not files:
            sys.exit(f"{wheel} carries no licence file")
        for i in ids:
            texts.setdefault(i, []).extend(f"packages/{wheel}!{f}" for f in files)
    for name, ids in spec["notices"].items():
        for i in ids:
            texts.setdefault(i, []).append(f"licenses/{name}.txt")
    index = {
        "expression": spec["expression"],
        "paths": (
            "Paths are the package's files; packages/<wheel>!<member> is a member of a wheel, which in"
            " a built site is the blob manifest.json's run worker gives that path and its hash."
        ),
        "own": spec["base"],
        "texts": {i: sorted(set(paths)) for i, paths in sorted(texts.items())},
    }
    (out / "licenses").mkdir(exist_ok=True)
    (out / "licenses" / "index.json").write_text(json.dumps(index, indent=2) + "\n")
    problems = _problems(out)
    if problems:
        sys.exit("\n".join(problems))


def _exists(package, path):
    if "!" not in path:
        file = package / path
        return file.is_file() and file.stat().st_size > 0
    wheel, member = path.split("!", 1)
    with zipfile.ZipFile(package / wheel) as archive:
        return member in archive.namelist() and archive.getinfo(member).file_size > 0


def _problems(package):
    index = json.loads((package / "licenses" / "index.json").read_text())
    problems = []
    for i in _ids(index["expression"]):
        if i in index["own"]:
            continue
        paths = index["texts"].get(i, [])
        if not paths:
            problems.append(f"{i}: no text in the package")
        problems.extend(f"{i}: {p} is missing or empty" for p in paths if not _exists(package, p))
    manifest = package / "manifest.json"
    if manifest.exists():
        license = json.loads(manifest.read_text())["license"]
        if license != index["expression"]:
            problems.append("manifest.json's license is not the expression")
    return problems


if __name__ == "__main__":
    mode, *args = sys.argv[1:]
    if mode == "write":
        write(args[0], pathlib.Path(args[1]))
    elif mode == "check":
        problems = _problems(pathlib.Path(args[0]))
        print("\n".join(problems) or "every licence has its text")
        sys.exit(1 if problems else 0)
    else:
        sys.exit(__doc__)
