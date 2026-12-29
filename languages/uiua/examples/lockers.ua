# A hundred lockers, a hundred pupils. Pupil 1 turns every door,
# pupil 2 every second one, pupil 3 every third. Which stay open?
Lockers ← +1⇡100

# A table of 0 and 1: does this pupil turn this door?
Turns ← =0⊞◿ Lockers Lockers
Open  ← =1◿2/+Turns
▽Open Lockers

# The table as a picture. Type a name and press Format, or complete
# it: names become glyphs. "table modulo" is ⊞◿, and "keep" is ▽.
▽4≡▽4 -Turns 1
