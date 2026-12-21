"""The notices of source files that have a licence of their own, for a build that has to show them.

    notices.py <root> <file or directory>...

Of the comments before a file's code, those with a copyright or a dedication to the public
domain; each once, with the files that carry it.
"""

import re
import sys
from pathlib import Path

HEAD = re.compile(r"(?:\s+|//[^\n]*\n|/\*.*?\*/)*", re.DOTALL)
# Lines with `//` that follow one another, blank ones between them too, are one comment.
COMMENT = re.compile(r"/\*.*?\*/|//[^\n]*\n(?:\s*//[^\n]*\n)*", re.DOTALL)
NOTICE = re.compile(r"copyright|public domain", re.IGNORECASE)
MARKS = re.compile(r"^[ \t]*(?:/\*+-?|\*+/|//+|\*+(?!/))[ \t]?|\s*\*+/$", re.MULTILINE)


def main(root: Path, paths: list[str]) -> None:
    files = sorted(
        file
        for path in paths
        for file in ((root / path).rglob("*") if (root / path).is_dir() else [root / path])
        if file.suffix in {".c", ".cpp", ".h"}
    )
    found: dict[str, tuple[str, list[str]]] = {}
    for file in files:
        head = HEAD.match(file.read_text())
        for comment in COMMENT.findall(head.group() if head else ""):
            if not NOTICE.search(comment):
                continue
            text = "\n".join(line.rstrip() for line in MARKS.sub("", comment).splitlines()).strip()
            _, names = found.setdefault(" ".join(text.split()), (text, []))
            names.append(str(file.relative_to(root)))
    if not found:
        sys.exit(f"no notice in {paths}")
    for text, names in found.values():
        print(f"{'=' * 78}\n{', '.join(names)}\n\n{text}\n")


main(Path(sys.argv[1]), sys.argv[2:])
