"""Repacks coq-lsp's `core-fs.zip` for the Rocq package (modules/languages/rocq.nix).

The archive holds the file system the Rocq worker boots with: the prelude, the standard library, the
OCaml plugins and findlib's metadata. It also holds, for every library module, its source (`.v`) and
its cross-reference table (`.glob`), which checking never reads: 40 MB of 110. This drops them, and
writes the rest as two files:

- `core-fs.zip`: all but the standard library, stored, so that the host's own compression (brotli)
  works across the whole archive and not file by file under deflate. Rocq lists the library's
  directories when it starts, so they are there, each with a file (the worker skips empty ones).
- `stdlib.pack`: the standard library, in the form of `languages/pack.ts`. The worker fetches it for the
  first text that requires something (worker.ts).

    python3 repack.py <core-fs.zip> <out-dir>
"""

import json
import os
import struct
import sys
import zipfile

DROP = (".v", ".glob", ".vos")
STDLIB = "static/rocqlib/user-contrib/Stdlib/"
EPOCH = (1980, 1, 1, 0, 0, 0)

source, target = sys.argv[1:3]
library = []
with (
    zipfile.ZipFile(source) as zin,
    zipfile.ZipFile(os.path.join(target, "core-fs.zip"), "w", zipfile.ZIP_STORED) as zout,
):

    def store(name, data):
        entry = zipfile.ZipInfo(name, EPOCH)
        entry.compress_type = zipfile.ZIP_STORED
        entry.external_attr = 0o644 << 16
        zout.writestr(entry, data)

    for info in sorted(zin.infolist(), key=lambda i: i.filename):
        # Directories are made as files are written.
        if info.is_dir() or info.filename.endswith(DROP):
            continue
        if info.filename.startswith(STDLIB):
            library.append((info.filename, zin.read(info)))
        else:
            store(info.filename, zin.read(info))
    for directory in sorted({os.path.dirname(name) for name, _ in library}):
        store(f"{directory}/.keep", b"The files here come later.\n")

header = json.dumps([[name, len(data)] for name, data in library]).encode()
with open(os.path.join(target, "stdlib.pack"), "wb") as out:
    out.write(struct.pack(">I", len(header)) + header)
    for _, data in library:
        out.write(data)
