-- How long does a password last if
-- a thief tries them all, ten each
-- second? Try one of your own.
import Data.List (inits)
import Text.Printf (printf)

mine :: String
mine = "lazy"

-- One list without an end holds them all: a, b, … z, aa, ab, …
-- Only as much of it is made as somebody looks at.
passwords :: [String]
passwords = "" : [p ++ [c] | p <- passwords, c <- ['a' .. 'z']]

guesses :: String -> Int
guesses password = length (takeWhile (/= password) passwords)

main :: IO ()
main = mapM_ report (drop 1 (inits mine))
  where
    report p = row p (guesses p) (fromIntegral (guesses p) / 600)
    row :: String -> Int -> Double -> IO ()
    row = printf "%-6s%7d guesses%7.1f min\n"
