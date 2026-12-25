// `fip` asks the compiler to prove that a function reuses the memory of its
// argument and allocates nothing else: the compiler checks it, and says why
// when a function does not qualify (as in the example "A function that is not fip").
type shape
  Circle(radius : int)
  Square(side : int)
  Pair(first : shape, second : shape)

// Swaps the parts of every pair, rebuilt in place. `fbip` also allows the
// recursion to use the stack.
fbip fun swap(s : shape) : shape
  match s
    Pair(a, b) -> Pair(swap(b), swap(a))
    other -> other

// Reverses a list, onto the list in `acc`: the cells are reused.
fip fun reverse-onto(xs : list<int>, acc : list<int>) : list<int>
  match xs
    Cons(x, xx) -> reverse-onto(xx, Cons(x, acc))
    Nil -> acc

fun main()
  println(reverse-onto([1, 2, 3], []).show)
  match swap(Pair(Circle(1), Pair(Square(2), Circle(3))))
    Pair(Pair(Circle(c), Square(s)), Circle(r)) -> println([c, s, r].show)
    _ -> println("unexpected")
