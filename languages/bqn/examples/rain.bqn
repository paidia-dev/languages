# How much rain stays between these walls? Change their heights.
walls ← 3‿1‿0‿5‿2‿4‿1‿0‿6‿2‿3‿0‿4

# Water stands as high as the lower one of two walls: the highest
# on its left and the highest on its right.
water ← (⌈`walls) ⌊ ⌈`⌾⌽ walls

# For each height, from the top: air is 0, water 1 and a wall 2.
rows ← ⌽ ↕ ⌈´ walls
•Out˘ " ░█" ⊏˜ (rows <⌜ water) + rows <⌜ walls

# The value of the last line is shown. Type a glyph as \ and its
# key: \x gives 𝕩, \d gives ↕. Format does it for a whole program.
+´ water - walls
