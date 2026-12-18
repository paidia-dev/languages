example : 2 ^ 10 = 1024 := by decide

example : ∀ x : Fin 5, x * 1 = x := by decide

theorem linear (a b : Nat) (h : a < b) : 2 * a + 1 < 2 * b := by omega

#print axioms linear
