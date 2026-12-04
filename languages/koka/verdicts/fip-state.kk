// A `fip` function and an `fbip` one.
type tree
  Leaf
  Node(left : tree, value : int, right : tree)

fbip fun mirror(t : tree) : tree
  match t
    Node(l, v, r) -> Node(mirror(r), v, mirror(l))
    Leaf -> Leaf

fip fun reverse-onto(xs : list<int>, acc : list<int>) : list<int>
  match xs
    Cons(x, xx) -> reverse-onto(xx, Cons(x, acc))
    Nil -> acc

fun flatten(t : tree) : list<int>
  match t
    Node(l, v, r) -> flatten(l) ++ [v] ++ flatten(r)
    Leaf -> []

fun main()
  val t = Node(Node(Leaf, 1, Leaf), 2, Node(Leaf, 3, Leaf))
  println(flatten(mirror(t)).show)
  println(reverse-onto(flatten(t), []).show)
