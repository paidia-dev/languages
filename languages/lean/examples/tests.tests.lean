/-- Numbers that change little are stored as differences: the first
compares with `before`, and each other one with the one before it. -/
def differences (before : Int) : List Int → List Int
  | [] => []
  | x :: xs => (x - before) :: differences x xs

/-- Back again. -/
def restore (before : Int) : List Int → List Int
  | [] => []
  | d :: ds => (before + d) :: restore (before + d) ds

theorem restore_differences (before : Int) (xs : List Int) :
    restore before (differences before xs) = xs := sorry

theorem same_length (before : Int) (xs : List Int) :
    (differences before xs).length = xs.length := sorry
