"""Takes ManimGX's wheel for the browser apart (python-manim.nix):

    parts.py <wheel> <hypher's tries/> <out> <pattern>...

- `<out>/player.js` and `<out>/player.wasm`: its player for a page, which the engine (`_engine.abi3.so`) carries.
- `<out>/manimgx.whl`: the wheel with its files stored (docs/plan.md L95), and without the hyphenation patterns that
  no package here may hold (_typst/data.nix). Each `<pattern>` is a file of hypher's that the engine has compiled
  in. An empty one takes its place, so that a text in such a language is set without hyphens.
"""

import base64
import hashlib
import sys
import zipfile
from pathlib import Path

ENGINE = "manimgx/_engine.abi3.so"
# A trie of one state that leads nowhere: its place, then no transitions.
EMPTY = b"\0\0\0\x04\0"

wheel, tries, out = map(Path, sys.argv[1:4])


def only(data, part, what):
    """The place of `part`, which is there once."""
    if data.count(part) != 1:
        sys.exit(f"{ENGINE} has {what} {data.count(part)} times, not once")
    return data.index(part)


with zipfile.ZipFile(wheel) as given:
    engine = given.read(ENGINE)

    # The module is the last one that begins before the script, and ends where that begins.
    script = only(engine, b"/**\n * ManimGX's player, on a canvas.", "the player's script")
    end = b"export { initSync, __wbg_init as default };"
    (out / "player.js").write_bytes(engine[script : only(engine, end, "the script's end") + len(end)] + b"\n")
    (out / "player.wasm").write_bytes(engine[engine.rindex(b"\0asm\1\0\0\0", 0, script) : script])

    changed = engine
    for name in sys.argv[4:]:
        trie = (tries / name).read_bytes()
        at = only(changed, trie, name)
        changed = changed[:at] + EMPTY.ljust(len(trie), b"\0") + changed[at + len(trie) :]

    def entry(data):
        """How the wheel's RECORD lists the engine."""
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=")
        return f"{ENGINE},sha256={digest.decode()},{len(data)}\n".encode()

    with zipfile.ZipFile(out / "manimgx.whl", "w") as stored:
        for file in given.infolist():
            data = given.read(file)
            if file.filename == ENGINE:
                data = changed
            elif file.filename.endswith(".dist-info/RECORD"):
                only(data, entry(engine), "its entry in RECORD")
                data = data.replace(entry(engine), entry(changed))
            stored.writestr(file, data, zipfile.ZIP_STORED)
