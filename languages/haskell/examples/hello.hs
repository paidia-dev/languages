-- Every program starts at `main`.
main :: IO ()
main = do
  putStrLn "Hello, Haskell!"
  print (sum [1 .. 10 :: Int])
