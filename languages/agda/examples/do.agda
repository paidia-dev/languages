-- Who is the boss of my boss, if there is one?
module Chain where

open import Agda.Builtin.Equality
open import Agda.Builtin.Maybe

data Person : Set where
  ada ben cleo dan : Person

-- Not everybody has a boss.
boss : Person → Maybe Person
boss ada  = nothing
boss ben  = just ada
boss cleo = just ben
boss dan  = just ben

module Try where
  _>>=_ : {A B : Set} → Maybe A → (A → Maybe B) → Maybe B
  just x  >>= f = f x
  nothing >>= _ = nothing

-- `Try.do` takes the operation of the module Try between the lines:
-- it ends as soon as somebody has no boss.
bossOfBoss : Person → Maybe Person
bossOfBoss p = Try.do
  b ← boss p
  boss b

_ : bossOfBoss dan ≡ just ada
_ = refl

_ : bossOfBoss ben ≡ nothing
_ = refl
