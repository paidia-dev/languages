module Shapes.Square

import Greeting

||| The area of a square.
export
area : Nat -> Nat
area side = side * side

export
named : Nat -> String
named side = greeting "square of \{show side}"
