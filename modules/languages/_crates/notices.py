"""The licences of what a Rust program links (notices.nix), for its package:

    notices.py <texts of the SPDX licences> <rust-src's library> <Rust's COPYRIGHT-library.html>
        <directory of the target's rlibs> <notices.txt> <source.txt> [<cargo metadata> <package> <source>]

`notices.txt` lists each crate, `<name> <version> <licence>`, and then has their texts: the files
LICENSE*, COPYING*, NOTICE* and COPYRIGHT* of each, or the SPDX texts of the licence it declares when it
has none, each text once with the crates that carry it. The crates are those that cargo reaches from the
package by its normal dependencies, and Rust's standard library: its own parts, the crates it links for
the target, and the notices in the source files of its mathematics.

`source.txt` says where the source is of each crate under a licence that asks for it: on crates.io, or for
the program's own crates at `<source>`. `<package>` and `<source>` may be empty.
"""

import html
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import NamedTuple

TEXT = re.compile(r"(?:licen[cs]e|copying|notice|copyright|unlicense)", re.IGNORECASE)
ASKS_FOR_SOURCE = re.compile(r"\b(?:A?GPL|LGPL|MPL|EPL|EUPL|CDDL|CECILL)-")


class Crate(NamedTuple):
    name: str
    version: str
    licence: str
    directory: Path | None

    def __str__(self) -> str:
        return f"{self.name} {self.version}"


def linked(metadata: dict, package: str | None) -> list[Crate]:
    """The crates that a program links, without the program itself."""
    packages = {p["id"]: p for p in metadata["packages"]}
    nodes = {n["id"]: n for n in metadata["resolve"]["nodes"]}
    root = metadata["resolve"]["root"]
    if package is not None:
        [root] = [i for i, p in packages.items() if p["name"] == package and p["source"] is None]
    found, left = set(), [root]
    while left:
        for dep in nodes[left.pop()]["deps"]:
            if any(kind["kind"] is None for kind in dep["dep_kinds"]) and dep["pkg"] not in found:
                found.add(dep["pkg"])
                left.append(dep["pkg"])
    crates = []
    for p in (packages[i] for i in found):
        directory = Path(p["manifest_path"]).parent if p["source"] else None
        if p["license"] is None and directory is not None:
            sys.exit(f"{p['name']} {p['version']} declares no licence")
        if p["license"] is not None:
            crates.append(Crate(p["name"], p["version"], p["license"], directory))
    return sorted(crates)


def vendored(library: Path, rlibs: Path) -> list[Crate]:
    """The crates that the standard library links for a target."""
    built = {re.sub(r"^lib(.*)-[0-9a-f]+$", r"\1", file.stem) for file in rlibs.glob("*.rlib")}
    crates = []
    for manifest in sorted(library.glob("vendor/*/Cargo.toml")):
        package = tomllib.loads(manifest.read_text())["package"]
        if package["name"].replace("-", "_") in built:
            crates.append(
                Crate(package["name"], package["version"], package["license"], manifest.parent)
            )
    if not crates:
        sys.exit(f"no crate of {library}/vendor is in {rlibs}")
    return crates


def files(crate: Crate, spdx: Path) -> list[Path]:
    if crate.directory is None:
        return []
    own = sorted(f for f in crate.directory.iterdir() if TEXT.match(f.name) and f.is_file())
    declared = re.split(r"[()/\s]+", crate.licence)
    texts = own or [t for i in declared if (t := spdx / f"{i.rstrip('+')}.txt").is_file()]
    if not texts:
        sys.exit(f"no licence text for {crate} ({crate.licence})")
    return texts


def in_tree(copyright_page: Path) -> str:
    """What Rust's own page says of the files in its repository."""
    page = copyright_page.read_text()
    start, end = (page.index(f'<h2 id="{name}') for name in ("short-version", "out-of-tree"))
    text = html.unescape(re.sub(r"<[^>]+>", "", page[start:end]))
    return "\n".join(line.strip() for line in text.splitlines() if line.strip())


def main(argv: list[str]) -> None:
    spdx, library, page, rlibs, notices, source, *program = argv
    library = Path(library)
    metadata, package, own = program or (None, "", "")
    crates = linked(json.loads(Path(metadata).read_text()), package or None) if metadata else []
    builtins = library / "compiler-builtins"
    core = tomllib.loads((builtins / "compiler-builtins/Cargo.toml").read_text())["package"]
    standard = [
        Crate("compiler_builtins", core["version"], core["license"], builtins),
        *vendored(library, Path(rlibs)),
    ]

    sections: dict[str, list[str]] = {}
    for crate in [*crates, *standard]:
        for file in files(crate, Path(spdx)):
            names = sections.setdefault(file.read_text(errors="replace").strip(), [])
            if str(crate) not in names:
                names.append(str(crate))
    mathematics = subprocess.run(
        [sys.executable, "-I", Path(__file__).with_name("source_notices.py"), builtins / "libm", "src"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    sections[in_tree(Path(page))] = ["Rust's standard library, its own files"]
    sections[(Path(spdx) / "Unicode-3.0.txt").read_text().strip()] = [
        "Rust's standard library, its tables of Unicode"
    ]
    sections[mathematics.strip()] = ["Rust's standard library, the files of its mathematics"]

    listed = "\n".join(sorted({f"{c} {c.licence}" for c in [*crates, *standard]}))
    texts = "\n\n".join(f"==== {', '.join(names)} ====\n\n{text}" for text, names in sections.items())
    Path(notices).write_text(
        f"The crates that this program links, with the licence of each, and then their texts.\n\n{listed}\n\n{texts}\n"
    )
    Path(source).write_text(
        "".join(
            f"  {c}: {c.licence}\n    {address}\n"
            for c in crates
            if ASKS_FOR_SOURCE.search(c.licence)
            and (address := f"https://crates.io/crates/{c.name}/{c.version}" if c.directory else own)
        )
    )


main(sys.argv[1:])
