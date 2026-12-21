# Type a glyph as \ and its key: \x gives 𝕩, \d gives ↕. Format does it for a whole program.
Primes ← {
  range ← 2↓↕𝕩+1
  products ← ⥊ range ×⌜ range
  (¬range∊products) / range
}
•Show Primes 50

# Numbers in groups by what is left when they are divided by three.
•Show 3 (|⊔⊢) ↕10

# The value of the last line is shown.
⟨"primes"‿"up to", ≠⊸≍⟜(⌈´) Primes 100, 2‿3⥊↕6⟩
