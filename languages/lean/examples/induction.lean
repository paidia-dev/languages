-- `n + 0` reduces to `n` by `Nat.add`'s definition, so `rfl` proves it.
theorem add_zero' (n : Nat) : n + 0 = n := rfl

-- `0 + n` does not reduce: induction on `n`, its step using `ih`.
theorem zero_add' (n : Nat) : 0 + n = n := by
  induction n with
  | zero => rfl
  | succ k ih => rw [← Nat.add_assoc, ih]

#check zero_add'
