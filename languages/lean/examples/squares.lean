/-- No square ends in 2, 3, 7 or 8. -/
theorem last_digit (n : Nat) : n * n % 10 ∉ [2, 3, 7, 8] := by
  -- Of n only the last digit counts, and that is one of ten.
  rw [Nat.mul_mod]
  have small : n % 10 < 10 := Nat.mod_lt n (by decide)
  generalize n % 10 = digit at small ⊢
  -- So `decide` can try them all.
  revert digit
  decide

/-- So nobody has to look for the square root of this number. -/
theorem no_root : ¬ ∃ n, n * n = 123456787 := by
  intro ⟨n, square⟩
  have := last_digit n
  rw [square] at this
  exact this (by decide)

-- The last digits of the first squares: do you see a pattern?
#eval (List.range 21).map fun n => n * n % 10
