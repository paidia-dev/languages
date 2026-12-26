def total : List Nat → Nat
  | [] => 0
  | x :: xs => x + total xs

theorem total_append (xs ys : List Nat) : total (xs ++ ys) = total xs + total ys := sorry

theorem total_reverse (xs : List Nat) : total xs.reverse = total xs := sorry
