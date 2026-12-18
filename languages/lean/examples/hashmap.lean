import Std.Data.HashMap

open Std

def counts (words : List String) : HashMap String Nat :=
  words.foldl (fun m w => m.insert w (m.getD w 0 + 1)) {}

#eval (counts ["a", "b", "a", "c", "a"]).toList.mergeSort (fun x y => x.1 ≤ y.1)
