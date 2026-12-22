||| Loops over lists, trees and effects: values, order of effects, stability.
module Main

import Control.Monad.State
import Data.IORef
import Data.List
import Data.List1
import Data.SortedMap
import Data.String
import Data.Vect

-- Calls in the last field of a result, in each form the backend knows.

data Tree = Leaf | Node Tree Integer Tree

Show Tree where
  show Leaf = "."
  show (Node l x r) = "(\{show l} \{show x} \{show r})"

grow : Integer -> Tree -> Tree
grow x Leaf = Node Leaf x Leaf
grow x t@(Node l y r) = case compare x y of
  LT => Node (grow x l) y r
  EQ => t
  GT => Node l y (grow x r)

shuffle : List a -> List a -> List a
shuffle [] ys = ys
shuffle (x :: xs) ys = x :: shuffle ys xs

twice : List a -> List a
twice [] = []
twice (x :: xs) = x :: x :: twice xs

runs : Eq a => List a -> List (a, Nat)
runs [] = []
runs (x :: xs) =
  let (same, rest) = span (== x) xs
  in (x, S (length same)) :: runs (assert_smaller xs rest)

mutual
  evens : List a -> List a
  evens [] = []
  evens (x :: xs) = x :: odds xs

  odds : List a -> List a
  odds [] = []
  odds (_ :: xs) = evens xs

labels : Nat -> (Nat -> String) -> List (Nat -> String)
labels Z f = [f]
labels (S k) f = (\n => f (n + k)) :: labels k (\n => "<" ++ f n ++ ">")

data Chain : Type where
  End : Chain
  Link : (Integer -> Integer) -> Lazy Chain -> Chain

chain : Integer -> Chain
chain 0 = End
chain n = Link (* n) (chain (n - 1))

through : Integer -> Chain -> Integer
through x End = x
through x (Link f next) = through (f x) next

-- Effects, in order, and what stops them.

said : IORef (List String) -> String -> IO Integer
said log x = do
  modifyIORef log (x ::)
  pure (cast (length x))

bounded : Integer -> Either String Integer
bounded n = if n > 3 then Left "at \{show n}" else Right (n * 2)

-- Which of the types written with brackets
list : List a -> List a
list = id

main : IO ()
main = do
  printLn (foldr grow Leaf (list [5, 2, 8, 1, 9, 3]))
  printLn (shuffle [1, 3 .. 9] [2, 4 .. 6])
  printLn (twice (unpack "añ😀"))
  printLn (runs (unpack "aabbbca"))
  printLn (evens [1 .. 9], odds [1 .. 9])
  printLn (map ($ 5) (labels 3 show))
  printLn (through 2 (chain 6))

  printLn (foldr (\x, acc => show x ++ "(" ++ acc ++ ")") "." (list [1 .. 5]))
  printLn (foldr (-) 100 (list [1 .. 6]), foldl (-) 100 (list [1 .. 6]), foldr1 (-) (1 ::: [2 .. 5]))
  printLn (sortBy (compare `on` fst) [(2, "a"), (1, "b"), (2, "c"), (1, "d"), (0, "e"), (2, "f")])
  printLn (sort (words "the quick brown fox jumps over the lazy dog"))

  log <- newIORef []
  ns <- traverse (said log) (list ["one", "three", "", "fourth", "x"])
  for_ (list ["p", "q", "r"]) (said log)
  traverse_ (said log) (the (Vect 3 String) ["s", "t", "u"])
  ms <- for (list ["a", "bc"]) (said log)
  is <- sequence (list [said log "i", said log "ii", said log "iii"])
  sequence_ (list [putStr "1", putStr "2", putStr "3", putStr "4", putStrLn "5"])
  readIORef log >>= printLn . reverse
  printLn (ns, ms, is)
  for_ (the (List Integer) []) printLn
  for_ (Just 7) printLn

  printLn (traverse bounded (list [1, 2, 3]), traverse bounded (list [1, 5, 2, 9]), traverse_ bounded (list [4, 9]))
  printLn (map sequence (list [list [Just 1, Nothing, Just 3], list [Just 1, Just 2]]))
  printLn (sequence (list [list [1, 2], [3], [4, 5]]))
  printLn (traverse (\x => list [x, x * 10]) (list [1, 2, 3]))
  printLn (runState 1 (traverse (\x => do { modify (* x); get }) (list [1 .. 6])))
  printLn (execState "" (for_ (list [1 .. 7]) (\n => modify (++ show n))))
  printLn (SortedMap.toList (foldr (\w, m => insertWith (+) w 1 m) SortedMap.empty (words "a b a c b a")))
