-- What is the first element of a list that has none?
module Main

import Data.Vect

||| The first element of a vector that has one.
first : Vect (S n) a -> a
first (x :: _) = x

main : IO ()
main = printLn (first (the (Vect 0 Int) []))
