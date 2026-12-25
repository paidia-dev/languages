"""The notices of source files that have a licence of their own, for a build that has to show them.

    notices.py [--whole] <root> <file or directory>...

Of the comments before a file's code (with `--whole`, of all that begin a line), those with a copyright
or a dedication to the public domain; each once, with the files that carry it. The Go Authors' line,
which every file of Go has, says only that Go's licence holds.
"""

import re
import sys
from pathlib import Path

HEAD = re.compile(r"(?:\s+|//[^\n]*\n|/\*.*?\*/)*", re.DOTALL)
# Lines with `//` that follow one another, blank ones between them too, are one comment.
COMMENT = re.compile(r"/\*.*?\*/|//[^\n]*\n(?:\s*//[^\n]*\n)*", re.DOTALL)
LINE_COMMENT = re.compile(r"(?m)^[ \t]*(/\*.*?\*/|//[^\n]*\n(?:[ \t]*//[^\n]*\n)*)", re.DOTALL)
NOTICE = re.compile(r"copyright(?! (?:\(c\) )?\d{4} the go authors)|public domain", re.IGNORECASE)
MARKS = re.compile(r"^[ \t]*(?:/\*+-?|\*+/|//+|\*+(?!/))[ \t]?|\s*\*+/$", re.MULTILINE)


def main(whole: bool, root: Path, paths: list[str]) -> None:
    files = sorted(
        file
        for path in paths
        for file in ((root / path).rglob("*") if (root / path).is_dir() else [root / path])
        if file.suffix in {".c", ".cpp", ".h", ".rs", ".go", ".s"}
    )
    found: dict[str, tuple[str, list[str]]] = {}
    for file in files:
        text = file.read_text()
        head = HEAD.match(text)
        comments = LINE_COMMENT.findall(text) if whole else COMMENT.findall(head.group() if head else "")
        for comment in comments:
            if not NOTICE.search(comment):
                continue
            text = "\n".join(line.rstrip() for line in MARKS.sub("", comment).splitlines()).strip()
            _, names = found.setdefault(" ".join(text.split()), (text, []))
            names.append(str(file.relative_to(root)))
    if not found:
        sys.exit(f"no notice in {paths}")
    for text, names in found.values():
        print(f"{'=' * 78}\n{', '.join(names)}\n\n{text}\n")


WHOLE = sys.argv[1] == "--whole"
ROOT, *PATHS = sys.argv[2 if WHOLE else 1 :]
main(WHOLE, Path(ROOT), PATHS)
