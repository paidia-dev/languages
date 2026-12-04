// This declares `fip`, but the function is not: `ys` is dropped on one branch
// (deallocated) and the result allocates two cells for each one it takes. The
// program still compiles and runs; the compiler's warnings say what keeps the
// function from being `fip`.
fip fun stutter(xs : list<int>, ys : list<int>) : list<int>
  match xs
    Cons(x, xx) -> Cons(x, Cons(x, stutter(xx, ys)))
    Nil -> Nil

fun main()
  println(stutter([1, 2], [3]).show)
