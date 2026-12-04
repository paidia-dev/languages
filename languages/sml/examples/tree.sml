(* A datatype, and functions that match on its constructors. *)
datatype 'a tree = Leaf | Node of 'a tree * 'a * 'a tree

fun insert x Leaf = Node (Leaf, x, Leaf)
  | insert x (Node (l, y, r)) =
      if x < y then Node (insert x l, y, r)
      else if x > y then Node (l, y, insert x r)
      else Node (l, y, r)

fun toList Leaf = []
  | toList (Node (l, x, r)) = toList l @ [x] @ toList r

val tree = List.foldl (fn (x, t) => insert x t) Leaf [5, 2, 8, 1, 9, 3]
val sorted = toList tree
