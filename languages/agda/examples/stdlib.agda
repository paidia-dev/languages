-- Why nobody can refute that a thing is so, or is not so.
module Devil where

open import Data.Empty using (⊥)
open import Data.Sum using (_⊎_; inj₁; inj₂)
open import Relation.Nullary using (¬_)

-- The devil says: "I give you a million, or else you give me one
-- and I grant you any wish. I choose which." He takes the second.
-- Years later you bring him a million, and he says: "I have changed
-- my mind, it is the first. Here is your million."
--
-- Agda has no proof that every A holds or does not: A ⊎ ¬ A. But
-- nobody can refute it either. The proof is the devil's trick.
devil : {A : Set} → ¬ ¬ (A ⊎ ¬ A)
devil refuted = refuted (inj₂ λ a → refuted (inj₁ a))
