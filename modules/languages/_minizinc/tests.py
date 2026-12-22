"""MiniZinc's own tests as JSON, for languages/minizinc/upstream.check.ts.

    python3 tests.py <tests/spec> > tests.json

Each test is a comment at the head of a model, in YAML with tags: what to solve
it with, and which results are right. A test that needs what a playground does
not have is left out: a second model or a solution checker, more than one data
file, a solver's configuration file, another command than a solve. The reason
is counted, and printed at the end.

A value with a tag is written as an object of one key: {"set": [1, 2]},
{"approx": 1.5}, {"trim": "text"}, {"unordered": [1, 2]}.
"""

import json
import pathlib
import re
import sys
from collections import Counter

import yaml

SOLVERS = ["gecode", "chuffed", "highs", "cbc"]
MODELS = re.compile(r'include\s+"([^"]+)"')


class Loader(yaml.SafeLoader):
    """Reads the tags of MiniZinc's tests."""


def tagged(kind):
    """A mapping with its tag as `kind`."""

    def construct(loader, node):
        if isinstance(node, yaml.ScalarNode):
            return {"kind": kind}
        return {"kind": kind, **loader.construct_mapping(node, deep=True)}

    return construct


for tag in ["Test", "Result", "Error", "FlatZinc", "FlatZincJSON", "OutputModel"]:
    Loader.add_constructor(f"!{tag}", tagged(tag))


def solution(loader, node):
    if isinstance(node, yaml.ScalarNode):
        return {}
    return loader.construct_mapping(node, deep=True)


def numbers(loader, node):
    first, last = map(int, loader.construct_scalar(node).split(".."))
    return {"set": list(range(first, last + 1))}


def values(loader, node):
    return {"set": [loader.construct_object(key, deep=True) for key, _ in node.value]}


Loader.add_constructor("!Solution", solution)
Loader.add_constructor(
    "!SolutionSet", lambda loader, node: loader.construct_sequence(node, deep=True)
)
Loader.add_constructor("!Range", numbers)
Loader.add_constructor("tag:yaml.org,2002:set", values)
Loader.add_constructor(
    "!Approx", lambda loader, node: {"approx": float(loader.construct_scalar(node))}
)
Loader.add_constructor("!Trim", lambda loader, node: {"trim": loader.construct_scalar(node)})
Loader.add_constructor(
    "!Unordered",
    lambda loader, node: {"unordered": loader.construct_sequence(node, deep=True)},
)


def arguments(options):
    """The command's arguments, as MiniZinc's driver for Python writes them."""
    argv = []
    for name, value in options.items():
        option = {"all_solutions": "-a"}.get(name, name)
        if not option.startswith("-"):
            option = "--" + option.replace("_", "-")
        if value is True:
            argv.append(option)
        elif value is not False:
            argv += [option, str(value)]
    return argv


def read(path, test):
    """A test as the check runs it, or the reason why it cannot."""
    if test.get("type", "solve") != "solve":
        return "another command than a solve"
    text = path.read_text()
    if any((path.parent / name).is_file() for name in MODELS.findall(text)):
        return "a second model"
    files = test.get("extra_files", [])
    if any(name.endswith(".mzn") for name in files):
        return "a second model or a checker"
    if len(files) > 1:
        return "more than one data file"
    options = test.get("options", {})
    if path.parent.name == "param_file":
        return "a parameter file"
    # The tests call Gecode's own command, which has an option that MiniZinc's Gecode has not.
    if "restart" in options:
        return "an option of Gecode's own command"
    solvers = [s for s in test.get("solvers", SOLVERS) if s in SOLVERS]
    if not solvers:
        return "a solver of its own"
    expected = test.get("expected", [])
    return {
        "name": str(path),
        "text": text,
        "data": (path.parent / files[0]).read_text() if files else "",
        "solvers": solvers,
        "argv": arguments(options),
        "expected": expected if isinstance(expected, list) else [expected],
    }


root = pathlib.Path(sys.argv[1])
tests = []
left = Counter()
for path in sorted(root.rglob("*.mzn")):
    head = re.match(r"/\*\*\*\n(.*?)\n\*\*\*/", path.read_text(), flags=re.S)
    if not head:
        left["no test: part of another"] += 1
        continue
    try:
        found = list(yaml.load_all(head.group(1), Loader))
    except yaml.YAMLError:
        left["values that only Python reads"] += 1
        continue
    for test in found:
        case = read(path, test)
        if isinstance(case, str):
            left[case] += 1
        else:
            case["name"] = str(path.relative_to(root))
            tests.append(case)

json.dump(tests, sys.stdout)
print(len(tests), "tests;", "; ".join(f"{n} left out: {why}" for why, n in left.items()), file=sys.stderr)
