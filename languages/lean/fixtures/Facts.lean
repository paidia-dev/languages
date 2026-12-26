/-! What a site's own module may hold (checks.lean-tests): an axiom, a gap, and what rests on each. -/

axiom Facts.small : ∀ n : Nat, n < 5

theorem Facts.smaller (n : Nat) : n < 6 := Nat.lt_succ_of_lt (Facts.small n)

theorem Facts.none (n : Nat) : n < 0 := sorry
