"""Prints what an R package's source says of its licences: DESCRIPTION, the files on licences, and each
notice in the head of a file of its compiled part.

    python3 notices.py <source directory>
"""

import os
import re
import sys

root = sys.argv[1]
NAMES = re.compile(r"(licen[cs]e|copying|copyright|notice)", re.I)
C = re.compile(r"/\*.*?\*/|(?:^[ \t]*//[^\n]*\n)+", re.S | re.M)
FORTRAN = re.compile(r"(?:^[Cc*!].*\n)+", re.M)
COMMENTS = dict.fromkeys((".c", ".h", ".cc", ".cpp", ".hpp"), C) | dict.fromkeys((".f", ".f90", ".f95"), FORTRAN)

texts = [os.path.join(root, "DESCRIPTION")]
notices = {}
for directory, below, files in os.walk(root):
    below[:] = sorted(d for d in below if d not in ("tests", "man", "R", "vignettes"))
    for name in sorted(files):
        path = os.path.join(directory, name)
        if NAMES.match(name):
            texts.append(path)
        elif (comments := COMMENTS.get(os.path.splitext(name)[1].lower())) is not None:
            with open(path, encoding="utf-8", errors="replace") as file:
                for comment in comments.findall(file.read()):
                    if re.search(r"copyright|public domain", comment, re.I):
                        notices.setdefault(comment.strip(), os.path.relpath(path, root))

for path in texts:
    with open(path, encoding="utf-8", errors="replace") as file:
        print(f"==== {os.path.relpath(path, root)}\n\n{file.read()}")
for notice, path in notices.items():
    print(f"==== in {path}\n\n{notice}\n")
