||| Files and directories, and the errors of what is not there.
module Main

import System.Directory
import System.File

said : Show a => String -> Either FileError a -> IO ()
said what (Left e) = putStrLn "\{what}: \{show e}"
said what (Right x) = putStrLn "\{what}: \{show x}"

main : IO ()
main = do
  said "create" !(createDir "d")
  said "again" !(createDir "d")
  said "write" !(writeFile "d/a" "héllo\nworld\n")
  said "append" !(appendFile "d/a" "end")
  said "read" !(readFile "d/a")
  said "list" !(listDir "d")
  said "remove" !(removeFile "d/a")
  said "read" !(readFile "d/a")
  printLn !(changeDir "d")
  printLn !(changeDir "..")
  removeDir "d"
  putStrLn "after"
  said "list" !(listDir "d")
  printLn !(changeDir "d")
