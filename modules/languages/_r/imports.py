"""Checks that a page has every function that a shared library calls.

    python3 imports.py <emscripten> <module> [<library>...] -- <library>...

Emscripten links a library without asking, and a function that is nowhere fails when it is called. Each
library after `--' may call what R's program (<module>/r.wasm and what Emscripten's r.js gives) and the
other libraries named have. Prints those that nothing has, and fails.
"""

import re
import sys

sys.path.insert(0, sys.argv[1])
from tools import webassembly  # noqa: E402


def read(path):
    """What a module of WebAssembly gives and what it asks for."""
    with webassembly.Module(path) as module:
        gives = {e.name for e in module.get_exports()}
        asks = {
            i.field
            for i in module.get_imports()
            if i.module in ("env", "GOT.func", "GOT.mem")
        }
    return gives, asks


main = sys.argv[2]
at = sys.argv.index("--")
libraries = sys.argv[at + 1 :]
known, _ = read(f"{main}/r.wasm")
for library in sys.argv[3:at] + libraries:
    known |= read(library)[0]
with open(f"{main}/r.js", encoding="utf-8") as file:
    known |= set(re.findall(r"[A-Za-z_$][\w$]*", file.read()))
missing = {
    f"{name} (in {library.rsplit('/', 1)[-1]})"
    for library in libraries
    for name in read(library)[1] - known
    if not name.startswith("invoke_")
}
if missing:
    print("\n".join(sorted(missing)), file=sys.stderr)
    sys.exit(1)
