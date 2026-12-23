"""The font of deduxit's drawings, for the drawings themselves (modules/languages/logic.nix).

A drawing names Euler Math and holds no font, and an image on a page cannot use the page's. This
writes `font.css`: Euler Math with the characters that deduxit sets, in the drawing's own style sheet.

    font.py <deduxit's source> <font.css>
"""

import base64
import re
import sys
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

source, out = map(Path, sys.argv[1:])

# deduxit lists every character its drawings set, with the count.
listed = re.search(
    r"const CHARACTERS: \[char; (\d+)\] = \[(.*?)\n\];",
    (source / "core/src/export/svg/font.rs").read_text(encoding="utf-8"),
    re.DOTALL,
)
assert listed, "deduxit's font.rs lists its characters in another way"
characters = [c[-1] for c in re.findall(r"'(\\?.)'", listed[2])]
assert len(characters) == int(listed[1]), f"{len(characters)} characters, not {listed[1]}"

font = TTFont(source / "cli/fonts/Euler-Math.otf")
options = subset.Options(flavor="woff2", layout_features=[], hinting=False)
options.drop_tables += ["FFTM", "MATH"]
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=map(ord, characters))
subsetter.subset(font)
file = BytesIO()
subset.save_font(font, file, options)
data = base64.b64encode(file.getvalue()).decode()
out.write_text(
    f'@font-face{{font-family:"Euler Math";src:url(data:font/woff2;base64,{data}) format("woff2")}}'
)
