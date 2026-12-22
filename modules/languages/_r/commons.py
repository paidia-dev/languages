"""Checks that each COMMON block of Fortran has one size, wherever it is declared.

    python3 commons.py <llvm-readobj> <object or library>...

The linker takes any one of a block's declarations (flang-common.patch says why), so a smaller one would let
the rest of the program write past its end. Prints the blocks with more than one size, and fails.
"""

import re
import subprocess
import sys

readobj, *files = sys.argv[1:]
sizes = {}
for file in files:
    symbols = subprocess.run(
        [readobj, "--symbols", file], check=True, capture_output=True, text=True
    ).stdout.split("  Symbol {")
    for symbol in symbols[1:]:
        name = re.search(r"Name: (\S+)", symbol)
        size = re.search(r"\bSize: (\S+)", symbol)
        if name and size and "Type: DATA" in symbol and "BINDING_WEAK" in symbol:
            sizes.setdefault(name[1], set()).add(int(size[1], 0))
wrong = {name: found for name, found in sizes.items() if len(found) > 1}
for name, found in sorted(wrong.items()):
    print(f"the COMMON block {name.rstrip('_')} has several sizes: {sorted(found)}", file=sys.stderr)
sys.exit(1 if wrong else 0)
