||| Strings with characters of one, two, three and four bytes: the operations count characters.
module Main

import Data.IORef
import Data.List
import Data.String
import Data.String.Iterator

%default partial

given : a -> IO a
given x = newIORef x >>= readIORef

strings : List String
strings = ["", "a", "abc", "héllo", "日本語", "😀", "a😀b", "😀😁😂", "ｆ", "e\x301;", "tab\tnewline\n", "\"quoted\" \\"]

each : Show b => String -> (String -> b) -> IO ()
each title f = do
  putStrLn title
  for_ strings $ \s => do
    s <- given s
    putStrLn "  \{show (f s)}"

nonEmpty : (String -> b) -> String -> Maybe b
nonEmpty f "" = Nothing
nonEmpty f s = Just (f s)

iterate : String -> List Char
iterate s = withString s (go [])
  where
    go : List Char -> (1 it : StringIterator s) -> List Char
    go acc it = case uncons s it of
      EOF => reverse acc
      Character c it' => go (c :: acc) it'

main : IO ()
main = do
  each "show" id
  for_ strings putStrLn
  each "length" length
  each "strLength" strLength
  each "reverse" reverse
  each "unpack" Prelude.unpack
  each "pack" (pack . reverse . Prelude.unpack)
  each "head" $ nonEmpty prim__strHead
  each "tail" $ nonEmpty prim__strTail
  each "last" $ nonEmpty (\s => prim__strIndex s (strLength s - 1))
  each "substr" $ \s => (strSubstr 1 1 s, strSubstr 0 2 s, strSubstr (-1) 3 s, strSubstr 1 (-1) s, strSubstr 9 1 s)
  each "substr of naturals" $ \s => (substr 1 2 s, substr 0 1 s)
  each "uncons" strUncons
  each "iterate" iterate
  each "words" words
  each "lines" lines
  each "cons" (strCons '😀')
  each "toUpper" toUpper
  each "compare" $ \s => map (compare s) strings
  each "infix" $ \s => map (isInfixOf s) strings
  each "padLeft" (padLeft 5 '.')
  each "asList" $ \s => case asList s of { [] => Nothing; (c :: cs) => Just c }
  printLn (sort strings)
