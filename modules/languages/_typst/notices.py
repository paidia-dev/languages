"""The notices of the data in Typst's crates, which the crates' own licences leave out (typst.nix):

    notices.py <crates' notices> <hypher's patterns/> <two-face's acknowledgements> <SPDX texts> <out> <pattern>...

Writes the crates' notices without those of the fonts that typst-assets has for a feature that is off, and
`typst-data.NOTICE.txt`: the citation styles in hayagriva, the hyphenation patterns in hypher, each with the
notice that opens its file, and the syntax definitions in two-face. Each `<pattern>` is a file of hypher's that
the build leaves out.
"""

import re
import sys
from pathlib import Path

crates, patterns, acknowledgements, spdx, out = map(Path, sys.argv[1:6])
left_out = set(sys.argv[6:])
RULE = "=" * 80

# typst-assets' notice is of sections between two rules, each beginning with the files it is of.
text = crates.read_text()
SECTION = re.compile(rf"^{RULE}\n((?:(?!^{RULE}$).*\n)*?)^{RULE}\n", re.MULTILINE)
LAST = re.compile(rf"^{RULE}\n\n?(?=The license below applies to:\n\n\* Foxit)", re.MULTILINE)
fonts = 0


def kept(section: re.Match[str]) -> str:
    global fonts
    of = re.findall(r"^\* .*(?:\n  .*)*", section[1].split("\n\n")[1] if "\n\n" in section[1] else "", re.MULTILINE)
    if of and all("files/fonts/" in file for file in of):
        fonts += 1
        return ""
    return section[0]


start = text.index("==== typst-assets ")
end = text.find("\n==== ", start + 1)
own = LAST.sub(f"{RULE}\n{RULE}\n", text[start:end])
own = SECTION.sub(kept, own)
if fonts != 5 or "files/fonts/" in own:
    sys.exit(f"typst-assets names its fonts another way: {fonts} sections of them, not 5")
(out / "typst.THIRD-PARTY-NOTICES.txt").write_text(text[:start] + own + text[end:])

files = sorted(patterns.glob("*.tex"))
if missing := left_out - {file.name for file in files}:
    sys.exit(f"hypher has no {missing}")
files = [file for file in files if file.name not in left_out]
heads = []
for file in files:
    head = "".join(
        line.removeprefix("%").removeprefix(" ")
        for line in re.match(r"(?:%.*\n|\s*\n)*", file.read_text())[0].splitlines(keepends=True)
    ).strip()
    if not re.search(r"copyright|licen[cs]e", head, re.IGNORECASE):
        sys.exit(f"{file.name} begins with no notice")
    heads.append(f"---- {file.name} ----\n\n{head}\n")

definitions, themes, _ = acknowledgements.read_text().partition("\n# Themes\n")
if not themes:
    sys.exit("two-face's acknowledgements have no part of themes after that of syntaxes")

(out / "typst-data.NOTICE.txt").write_text(
    f"""What typst_playground_bg.wasm holds beside programs, and whose it is.

{RULE}
The citation styles and locales of the Citation Style Language project, https://citationstyles.org
(by way of hayagriva), under the Creative Commons Attribution-ShareAlike 3.0 Unported licence. Each names
its authors and contributors in itself. They are unchanged, in another form (CBOR).

{(spdx / "CC-BY-SA-3.0.txt").read_text()}
{RULE}
The hyphenation patterns of the TeX community, https://www.hyphenation.org (by way of hypher), unchanged, in
another form (a trie for each language). The notice of each file follows. Where one offers a choice, it is
taken under the MIT licence if that is among it, and the Hungarian ones under the LGPL-2.1. Those under the
LPPL, version 1 or later, are taken under version 1.3c. Its text and the LGPL's are after the notices.

{chr(10).join(heads)}
{(spdx / "LPPL-1.3c.txt").read_text()}
{(spdx / "LGPL-2.1-only.txt").read_text()}
{RULE}
The syntax definitions of Sublime Text's packages and of others (by way of bat and two-face), for the colours
of `raw' text.

{definitions}
"""
)
