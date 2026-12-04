module Nat where

open import Agda.Builtin.Equality

-- The natural numbers and their addition.
data ℕ : Set where
  zero : ℕ
  suc  : ℕ → ℕ

_+_ : ℕ → ℕ → ℕ
zero  + m = m
suc n + m = suc (n + m)

cong-suc : {m n : ℕ} → m ≡ n → suc m ≡ suc n
cong-suc refl = refl

-- Adding zero on the right needs induction: `n + zero` does not reduce.
+-identityʳ : (n : ℕ) → n + zero ≡ n
+-identityʳ zero    = refl
+-identityʳ (suc n) = cong-suc (+-identityʳ n)
