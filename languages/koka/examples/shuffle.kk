// A perfect shuffle: halve the pack, and take a card from each half in
// turn. How many of them bring all 52 cards home? `fip` has the compiler
// prove that no memory is asked for: the pack is rebuilt in its own place.

// A card from each half, in turn, onto those that are `done`.
fip fun riffle(xs : list<int>, ys : list<int>, done : list<int>) : list<int>
  match xs
    Nil -> reverse-onto(ys, done)
    Cons(x, xx) -> match ys
      Nil -> Cons(x, reverse-onto(xx, done))
      Cons(y, yy) -> riffle(xx, yy, Cons(y, Cons(x, done)))

fip fun reverse-onto(xs : list<int>, done : list<int>) : list<int>
  match xs
    Cons(x, xx) -> reverse-onto(xx, Cons(x, done))
    Nil -> done

fun shuffle(pack : list<int>) : div list<int>
  val (top, bottom) = pack.split(pack.length / 2)
  riffle(top, bottom, []).reverse-onto([])

fun until-home(pack : list<int>, n : int) : <console,div> int
  println(n.show.pad-left(2) ++ ": " ++ pack.take(8).map(show).join(" ") ++ " ...")
  if n > 0 && pack == list(1, 52) then n else until-home(shuffle(pack), n + 1)

fun main()
  val n = until-home(list(1, 52), 0)
  println("Home again after " ++ n.show ++ " shuffles.")
