"""Repacks coq-lsp's `core-fs.zip` for the Rocq package (modules/languages/rocq.nix).

The archive holds the file system the Rocq worker boots with: the standard
library, the OCaml plugins and findlib's metadata. It also holds, for every
library module, its source (`.v`) and its cross-reference table (`.glob`), which
checking never reads: 40 MB of 110. This drops them, and stores the rest
uncompressed so that the host's own compression (brotli) works across the whole
archive and not file by file under deflate. The worker unpacks either kind.

    python3 repack.py <core-fs.zip> <out.zip>
"""

import sys
import zipfile

DROP = (".v", ".glob", ".vos")
EPOCH = (1980, 1, 1, 0, 0, 0)

source, target = sys.argv[1:3]
with zipfile.ZipFile(source) as zin, zipfile.ZipFile(target, "w", zipfile.ZIP_STORED) as zout:
    for info in sorted(zin.infolist(), key=lambda i: i.filename):
        # Directories are made as files are written.
        if info.is_dir() or info.filename.endswith(DROP):
            continue
        entry = zipfile.ZipInfo(info.filename, EPOCH)
        entry.compress_type = zipfile.ZIP_STORED
        entry.external_attr = 0o644 << 16
        zout.writestr(entry, zin.read(info))
