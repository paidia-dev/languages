"""Who holds the copyright on SWI-Prolog's files: its licence names nobody, and each file names its own.

    holders.py <file or directory>...
"""

import re
import sys
from pathlib import Path

HEAD = re.compile(r"Copyright \(c\)\s+(.*?)All rights reserved", re.DOTALL)
# What stands before a name on its line: the comment's marks and the years.
BEFORE = re.compile(r"^[\s%*]*[\d,\s-]*")

names: dict[str, str] = {}
for path in map(Path, sys.argv[1:]):
    for file in sorted(path.rglob("*")) if path.is_dir() else [path]:
        if file.suffix in {".c", ".h", ".js", ".pl"} and file.is_file():
            for head in HEAD.findall(file.read_text(errors="replace")[:4000]):
                for line in head.splitlines():
                    name = BEFORE.sub("", line).strip(" ,.;\x11")
                    if name:
                        names.setdefault(name.lower(), name)
if len(names) < 20:
    sys.exit(f"only {len(names)} holders: do the files still name them this way?")
print("\n".join(sorted(names.values())))
