-- A type class, two instances, and a function that works for any of them.
class Shape a where
  area :: a -> Double
  name :: a -> String

data Circle = Circle Double

data Rect = Rect Double Double

instance Shape Circle where
  area (Circle r) = pi * r * r
  name _ = "circle"

instance Shape Rect where
  area (Rect w h) = w * h
  name _ = "rectangle"

describe :: Shape a => a -> String
describe s = name s ++ " with area " ++ show (area s)

main :: IO ()
main = do
  putStrLn (describe (Circle 2))
  putStrLn (describe (Rect 3 4))
