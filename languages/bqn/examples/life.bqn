# Conway's Game of Life: a cell lives if the three by three cells around it hold three, or
# four when it is alive itself.
Life ← {∨´ 1‿𝕩 ∧ 3‿4 = +˝ ⥊ ⌽⟜𝕩¨ 1 -˜ ↕3‿3}

glider ← 8‿8 ↑ [0‿1‿0, 0‿0‿1, 1‿1‿1]

# The glider now, after four steps and after eight.
⊏⟜"·█"¨ Life⍟(4×↕3) glider
