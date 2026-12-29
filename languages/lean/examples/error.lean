/-- The last of some numbers. Lean asks for a proof that there is
one, and finds none: what if the list is empty? -/
def last (numbers : List Nat) : Nat :=
  numbers[numbers.length - 1]

-- With this condition it is right:
def lastOf (numbers : List Nat) (some : numbers ≠ []) : Nat :=
  numbers.getLast some

#eval lastOf [3, 1, 4, 1, 5] (by decide)
