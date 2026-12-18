module Do where

open import Agda.Builtin.Equality
open import Agda.Builtin.Maybe
open import Agda.Builtin.Nat

-- The operations of a monad in a module of their own: `Bind.do` takes them from there.
module Bind where
  _>>=_ : {A B : Set} → Maybe A → (A → Maybe B) → Maybe B
  just x  >>= f = f x
  nothing >>= _ = nothing

-- The number before n, if there is one.
pred : Nat → Maybe Nat
pred zero    = nothing
pred (suc n) = just n

twoBefore : Nat → Maybe Nat
twoBefore n = Bind.do
  m ← pred n
  pred m

_ : twoBefore 5 ≡ just 3
_ = refl

_ : twoBefore 1 ≡ nothing
_ = refl
