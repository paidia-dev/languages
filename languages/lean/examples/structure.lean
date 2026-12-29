/-- How long something takes. A length comes with a proof that the
minutes are fewer than 60, so nobody can write 1:75. -/
structure Length where
  hours : Nat
  minutes : Nat
  proper : minutes < 60 := by decide

namespace Length

def inMinutes (a : Length) : Nat := 60 * a.hours + a.minutes

def ofMinutes (n : Nat) : Length where
  hours := n / 60
  minutes := n % 60
  proper := Nat.mod_lt n (by decide)

-- With these, + and the output work for a length, too.
instance : Add Length where
  add a b := ofMinutes (a.inMinutes + b.inMinutes)

instance : ToString Length where
  toString a := s!"{a.hours} h {a.minutes} min"

end Length

def film : Length := { hours := 1, minutes := 48 }
def sequel : Length := { hours := 2, minutes := 25 }

#eval s!"Both films: {film + sequel}"
