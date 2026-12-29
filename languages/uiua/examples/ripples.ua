# Two stones fall into a pond. Where crest meets crest the water
# stands high; where crest meets trough it is still. Move a stone.
Stones ← [ℂ0.3 0.35 ℂ0.65 0.7]
Waves  ← 14
Size   ← 360

# How far each point of the water is from each stone
Axis ← ÷Size⇡Size
Far  ← ⊞(⌵-) Stones ˙⊞ℂ Axis

# The waves of all the stones add up: from 0, a trough, to 1.
Height ← ÷2+1 ÷⧻Stones /+∿×τ×Waves Far

Deep ← 0.02_0.15_0.32
Foam ← 0.85_0.97_0.95
⍉+Deep⊞×-Deep Foam Height
