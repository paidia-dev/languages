// Each call passes its two lists in swapped order.
fun interleave(xs : list<int>, ys : list<int>) : div list<int>
  match xs
    Cons(x, xx) -> Cons(x, interleave(ys, xx))
    Nil -> ys

fun main()
  println(interleave([1, 3, 5], [2, 4, 6]).show)
