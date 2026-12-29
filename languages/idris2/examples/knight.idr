-- Where can a knight go from here?
module Main

import Data.Fin
import Data.String

||| A `Fin 8` is a number below 8, so no square is off the board.
Square : Type
Square = (Fin 8, Fin 8)

||| Some steps along a line: not every step stays on the board.
step : Fin 8 -> Integer -> Maybe (Fin 8)
step at by = integerToFin (finToInteger at + by) 8

knightMoves : Square -> List Square
knightMoves (row, column) = do
  (down, right) <- [(1, 2), (2, 1), (2, -1), (1, -2),
                    (-1, -2), (-2, -1), (-2, 1), (-1, 2)]
  Just row' <- [step row down] | _ => []
  Just column' <- [step column right] | _ => []
  pure (row', column')

||| Where can the knight go? Try (0, 0), and then (8, 0).
knight : Square
knight = (5, 6)

main : IO ()
main = for_ (allFins 8) $ \row =>
  putStrLn $ unwords [square (row, column) | column <- allFins 8]
  where
    square : Square -> String
    square at = if at == knight then "N"
      else if at `elem` knightMoves knight then "x" else "."
