-- A tree in a mirror, and that in a mirror: is it the same again?
module Mirror where

open import Agda.Builtin.Equality
open import Agda.Builtin.Nat using (Nat)

data Tree : Set where
  leaf : Tree
  node : Tree → Nat → Tree → Tree

mirror : Tree → Tree
mirror leaf         = leaf
mirror (node l n r) = node (mirror r) n (mirror l)

-- Swapping left and right twice gives the tree back. A proof about
-- all trees is a function: it calls itself on the smaller ones.
twice : (t : Tree) → mirror (mirror t) ≡ t
twice leaf = refl
twice (node l n r) rewrite twice l | twice r = refl

-- Select these two words, and open the tab Normalise: mirror small
small : Tree
small = node (node leaf 1 leaf) 2 (node leaf 3 leaf)
