"""Packs R's files for the workers (languages/r/files.ts).

    python3 bundle.py <dir> <out>

Each directory of <dir> is a bundle, named as it is, and holds files at their places below /usr. A bundle
becomes <out>/<name>.data, its files one after another, and <out>/files.json lists all of them.
"""

import json
import os
import sys

source, out = sys.argv[1:]
listing = {"bundles": {}, "files": []}
for bundle in sorted(os.listdir(source)):
    top = os.path.join(source, bundle)
    listing["bundles"][bundle] = f"{bundle}.data"
    offset = 0
    with open(os.path.join(out, f"{bundle}.data"), "wb") as data:
        for directory, directories, files in os.walk(top, followlinks=True):
            directories.sort()
            for name in sorted(files):
                path = os.path.join(directory, name)
                with open(path, "rb") as file:
                    size = data.write(file.read())
                listing["files"].append([os.path.relpath(path, top), bundle, offset, size])
                offset += size
                # WebAssembly.compile takes any place, but typed views want whole words.
                offset += data.write(b"\0" * (-offset % 8))
listing["files"].sort()
with open(os.path.join(out, "files.json"), "w", encoding="utf-8") as file:
    json.dump(listing, file, separators=(",", ":"))
