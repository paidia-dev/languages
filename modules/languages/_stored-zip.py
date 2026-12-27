"""Writes a zip file anew with every file in it stored, not compressed (docs/plan.md L95).

    python3 -I _stored-zip.py <in.zip> <out.zip>

The names, their order, dates and modes stay. The transfer compresses the whole, across the files,
which it cannot do with files that are compressed one by one.
"""

import sys
import zipfile

source, target = sys.argv[1:]
with zipfile.ZipFile(source) as given, zipfile.ZipFile(target, "w") as stored:
    for entry in given.infolist():
        stored.writestr(entry, given.read(entry), zipfile.ZIP_STORED)
