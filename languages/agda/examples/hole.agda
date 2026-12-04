module Hole where

open import Agda.Builtin.Equality

data ℕ : Set where
  zero : ℕ
  suc  : ℕ → ℕ

_+_ : ℕ → ℕ → ℕ
zero  + m = m
suc n + m = suc (n + m)

-- Put the cursor in the hole and open Goals to see its type and what is in scope.
+-identityʳ : (n : ℕ) → n + zero ≡ n
+-identityʳ zero    = refl
+-identityʳ (suc n) = ?
