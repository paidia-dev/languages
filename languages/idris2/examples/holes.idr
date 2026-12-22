module Main

||| Reverses `xs` onto `done`. `?next` is a hole: a term still to be
||| written. Open Holes to see what each hole needs and can use, or ask
||| for the code actions at one: the compiler can search for the term.
reverseOnto : (xs, done : List a) -> List a
reverseOnto [] done = done
reverseOnto (x :: xs) done = ?next

||| Split `xs` into its cases first, by the code action at it. Then
||| search in each case.
appendNil : (xs : List a) -> xs ++ [] = xs
appendNil xs = ?equal
