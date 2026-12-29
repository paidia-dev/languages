-- Turns a table on its side: rows become columns.
module Main

import Data.String
import Data.Vect
import System.File

||| The rows of a table, if there are as many cells in each: from
||| here on, the type knows the size.
table : List (List String) -> Maybe (m ** n ** Vect m (Vect n String))
table [] = Nothing
table (r :: rs) = do
  rows <- traverse (toVect (length r)) (fromList (r :: rs))
  pure (_ ** _ ** rows)

||| The lines of the field Input.
readAll : IO (List String)
readAll = do
  False <- fEOF stdin | True => pure []
  line <- getLine
  (trim line ::) <$> readAll

main : IO ()
main = do
  lines <- readAll
  let cells = map words (filter (/= "") lines)
  let Just (_ ** _ ** rows) = table cells
    | Nothing => putStrLn "The rows are not all of one length."
  for_ (transpose rows) $ \column =>
    putStrLn (concatMap (padRight 9 ' ') column)
