-- Your code: Check runs the exercise's tests on it.
total :: [Int] -> Int
total [] = 0
total (x : xs) = x + total xs

main :: IO ()
main = print (total [1, 2, 3])
