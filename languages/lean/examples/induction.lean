/-- f 1 + f 2 + … + f n -/
def sum (f : Nat → Nat) : Nat → Nat
  | 0 => 0
  | n + 1 => sum f n + f (n + 1)

#eval sum (· ^ 3) 10   -- 1 + 8 + 27 + … + 1000
#eval sum id 10 ^ 2    -- (1 + 2 + 3 + … + 10)²

theorem triangle (n : Nat) : 2 * sum id n = n * (n + 1) := by
  induction n with
  | zero => rfl
  | succ n ih => simp only [sum, id]; grind

/-- The cubes add up to the square of the sum, for every n. -/
theorem cubes (n : Nat) : sum (· ^ 3) n = sum id n ^ 2 := by
  induction n with
  | zero => rfl
  | succ n ih =>
    have := triangle n
    simp only [sum, id, ih]
    grind
