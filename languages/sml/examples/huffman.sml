(* How a file gets smaller: a letter that is often there gets a short code,
   and a rare one a long code. The codes are the ways through a tree. *)
datatype tree = Leaf of int * char | Node of int * tree * tree

fun weight (Leaf (n, _)) = n
  | weight (Node (n, _, _)) = n

fun insert (t, []) = [t]
  | insert (t, u :: rest) =
      if weight t <= weight u then t :: u :: rest
      else u :: insert (t, rest)

(* The two lightest trees become one, until only one is left. *)
fun join (a :: b :: rest) =
      join (insert (Node (weight a + weight b, a, b), rest))
  | join trees = hd trees

fun codes way (Leaf (n, letter)) = [(letter, n, way)]
  | codes way (Node (_, a, b)) =
      codes (way ^ "0") a @ codes (way ^ "1") b

fun count [] = []
  | count (c :: rest) =
      let val (same, others) = List.partition (fn d => d = c) rest
      in Leaf (1 + length same, c) :: count others end

val text = "she sells sea shells"
val table = codes "" (join (foldl insert [] (count (explode text))))

fun line (letter, n, way) =
  print (str letter ^ "  " ^ Int.toString n ^ " times  " ^ way ^ "\n")

val () = app line table
val bitsBefore = 8 * size text
val bitsAfter = foldl (fn ((_, n, way), sum) => n * size way + sum) 0 table
