module Error where

data Bool : Set where
  true false : Bool

not : Bool → Bool
not true  = false
not false = not
