# Patterns like this one grow on the shells of cone snails. Three
# cells decide the colour of the one below them. Try rule 90 or 110.
rule ← 30
size ← 33

# The rule's answers for the three cells 000, 001, and so on
answers ← 2 | ⌊rule ÷ 2⋆↕8
Next ← {answers ⊏˜ +´ 4‿2‿1 × ¯1‿0‿1 ⌽¨ <𝕩}

# From one cell in the middle, row after row
start ← (⌊size÷2) = ↕size
rows ← > Next⍟(↕34) start

# Two rows fit into one line of characters.
two ← 1‿2 (+˝×)⎉1‿2 ∘‿2‿size ⥊ rows
•Out˘ two ⊏ " ▀▄█"
