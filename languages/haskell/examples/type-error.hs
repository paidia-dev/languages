-- GHC rejects this: a String is not a number.
main :: IO ()
main = putStrLn (1 + "one")
