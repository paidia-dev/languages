"""Prints the copyright and the licence that a font's `name' table holds.

    python3 font-licence.py <the table as ttx writes it>
"""

import sys
import xml.etree.ElementTree as xml

texts = {r.get("nameID"): r.text.strip() for r in xml.parse(sys.argv[1]).iter("namerecord")}
print(texts["0"] + "\n\n" + texts["13"])
