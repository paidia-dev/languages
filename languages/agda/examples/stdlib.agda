module Stdlib where

-- Modules of the standard library, loaded precompiled.
open import Data.Nat using (ℕ; _+_)
open import Data.Nat.Properties using (+-comm)
open import Relation.Binary.PropositionalEquality using (_≡_)

swap : (m n : ℕ) → m + n ≡ n + m
swap = +-comm
