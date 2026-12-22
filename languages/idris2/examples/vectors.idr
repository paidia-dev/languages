module Main

import Data.Vect

||| The type counts the elements: `zipped` takes two vectors of one length.
zipped : Vect n a -> Vect n b -> Vect n (a, b)
zipped [] [] = []
zipped (x :: xs) (y :: ys) = (x, y) :: zipped xs ys

||| Row `i` of `n` rows. A `Fin n` is a number below `n`, so there is
||| always such a row.
row : Fin n -> Vect n (Vect m a) -> Vect m a
row FZ (r :: _) = r
row (FS i) (_ :: rs) = row i rs

names : Vect 3 String
names = ["Ada", "Grace", "Edwin"]

main : IO ()
main = do
  printLn (zipped names [1815, 1906, 1979])
  -- `transpose` is the library's: 2 rows of 3 become 3 rows of 2.
  let table = transpose [[1, 2, 3], [4, 5, 6]]
  printLn (row 2 table)
  -- Try `row 3 table`: the compiler refuses it.
  printLn (product [1 .. 25])
