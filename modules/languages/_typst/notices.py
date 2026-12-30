"""The notices of Typst's crates (typst.nix), without those of the fonts that typst-assets has for a feature that is off:

    notices.py <crates' notices> <out>
"""

import re
import sys
from pathlib import Path

crates, out = map(Path, sys.argv[1:])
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
out.write_text(text[:start] + own + text[end:])
