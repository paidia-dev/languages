module Main

import Data.String
import System

||| The numbers of a text, one a line, up to the first empty line.
numbers : IO (List Integer)
numbers = do
  line <- getLine
  case parseInteger line of
    Nothing => pure []
    Just n => (n ::) <$> numbers

-- Standard input and the arguments are the fields below the code.
main : IO ()
main = do
  (_ :: args) <- getArgs
    | [] => pure ()
  putStrLn "Arguments: \{if null args then "none" else unwords args}"
  putStrLn "Sum: \{show (sum !numbers)}"
