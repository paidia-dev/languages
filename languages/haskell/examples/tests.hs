-- Your code: Check runs the exercise's tests on it. The score of a game of
-- bowling, from the pins of each throw: a strike (10) counts the next two
-- throws again, and a spare (10 in two throws) the next one.
score :: [Int] -> Int
score = frames 10
  where
    frames :: Int -> [Int] -> Int
    frames 0 _ = 0
    frames n (10 : rest) = 10 + sum (take 2 rest) + frames (n - 1) rest
    frames n (a : b : rest)
      | a + b == 10 = 10 + sum (take 1 rest) + frames (n - 1) rest
      | otherwise = a + b + frames (n - 1) rest
    frames _ rest = sum rest

main :: IO ()
main = print (score [10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1])
