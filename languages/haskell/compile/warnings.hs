import Data.List (sort)

head2 :: [Int] -> Int
head2 (x : _) = x

main = do
  let unused = 1 :: Int
  print (head2 [1, 2])
