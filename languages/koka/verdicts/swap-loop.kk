// A tail call that swaps its two arguments: after an odd number of calls the
// values are exchanged.
fun swap-n(a : int, b : int, n : int) : div (int, int)
  if n == 0 then (a, b) else swap-n(b, a, n - 1)

fun main()
  println(swap-n(1, 2, 3).show)
