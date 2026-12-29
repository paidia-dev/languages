-- A door that the compiler makes you close.
module Main

import Control.Linear.LIO

data State = Open | Closed

||| A door in a state, known to the compiler.
data Door : State -> Type where
  MkDoor : (knocks : Nat) -> Door s

||| The `1` says that the door is used exactly once: it cannot be
||| forgotten, and the old door is gone once it has changed.
withDoor : LinearIO io => (1 _ : (1 _ : Door Closed) -> L io ()) -> L io ()
withDoor act = act (MkDoor 0)

knock : LinearIO io => (1 _ : Door Closed) -> L {use = 1} io (Door Closed)
knock (MkDoor n) = do
  putStrLn "Knock \{show (S n)}"
  pure1 (MkDoor (S n))

open' : LinearIO io => (1 _ : Door Closed) -> L {use = 1} io (Door Open)
open' (MkDoor n) = do
  putStrLn "Open after \{show n} knocks"
  pure1 (MkDoor n)

close : LinearIO io => (1 _ : Door Open) -> L {use = 1} io (Door Closed)
close (MkDoor _) = do
  putStrLn "Closed"
  pure1 (MkDoor 0)

leave : LinearIO io => (1 _ : Door Closed) -> L io ()
leave (MkDoor _) = putStrLn "Gone"

main : IO ()
main = run $ withDoor $ \door => do
  door <- knock door
  door <- knock door
  door <- open' door
  -- Without this line the module is wrong: only a closed door can be left.
  door <- close door
  leave door
