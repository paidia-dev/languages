module Main where

import System.Environment (getArgs)

-- | The input holds a number a line, and the first argument names their sum.
main :: IO ()
main = do
  arguments <- getArgs
  let title = case arguments of
        [] -> "Sum"
        first : _ -> first
  numbers <- map read . lines <$> getContents
  putStrLn (title ++ ": " ++ show (sum numbers :: Double))
