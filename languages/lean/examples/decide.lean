import Std.Tactic.BVDecide

-- Some questions Lean answers by itself.

/-- `decide` tries every case: "not both" is "one of them not". -/
theorem de_morgan : ∀ p q : Bool, (!(p && q)) = (!p || !q) := by
  decide

/-- `omega` knows sums and remainders: of three numbers in a row,
one can be divided by three. -/
theorem one_of_three (n : Nat) :
    3 ∣ n ∨ 3 ∣ n + 1 ∨ 3 ∣ n + 2 := by
  omega

/-- `bv_decide` knows bits: two numbers can change places without a
third place to put one down. -/
theorem swap (a b : BitVec 32) :
    let x := a ^^^ b
    let y := x ^^^ b
    y = a ∧ x ^^^ y = b := by
  bv_decide

-- What the second proof rests on.
#print axioms one_of_three
