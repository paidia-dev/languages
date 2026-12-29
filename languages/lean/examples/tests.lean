/-- Numbers that change little are stored as differences: the first
compares with `before`, and each other one with the one before it. -/
def differences (before : Int) : List Int → List Int
  | [] => []
  | x :: xs => (x - before) :: differences x xs

/-- Back again. -/
def restore (before : Int) : List Int → List Int
  | [] => []
  | d :: ds => (before + d) :: restore (before + d) ds

#eval differences 20 [21, 21, 22, 24, 23, 21]

/-- Nothing is lost on the way, whatever the numbers are. -/
theorem restore_differences (before : Int) (xs : List Int) :
    restore before (differences before xs) = xs := by
  induction xs generalizing before with
  | nil => rfl
  | cons x xs ih =>
    have back : before + (x - before) = x := by omega
    simp [differences, restore, back, ih]

theorem same_length (before : Int) (xs : List Int) :
    (differences before xs).length = xs.length := by
  induction xs generalizing before with
  | nil => rfl
  | cons x xs ih => simp [differences, ih]
