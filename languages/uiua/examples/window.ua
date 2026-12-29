# Stained glass: points at random, and each pixel takes the colour
# of the point that is nearest. Try 20 points, or 200.
Points ← 70
Size   ← 360

# A pixel is a complex number, and so is a point.
Axis   ← ÷Size⇡Size
Places ← ℂ gen Points 1 gen Points 2
Far    ← ⍉⊞(⌵-) Places ˙⊞ℂ Axis

Colours ← [
  0.10_0.30_0.65 0.05_0.55_0.60 0.95_0.65_0.10
  0.80_0.15_0.20 0.98_0.88_0.65
]
Glass ← ⊏ ◿5≡≡(⊢⍏)Far Colours

# Lead between the panes, where two points are nearly as near
Near ← ≡≡(↙2⍆)Far
Lead ← >0.009≡≡/-Near
Glow ← -×2.5≡≡⊢Near 1.15
↧1××Lead Glow Glass
