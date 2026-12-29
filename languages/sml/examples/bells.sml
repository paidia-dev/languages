(* Church bells are too heavy for a tune. So ringers change their order:
   from row to row a bell may only trade places with its neighbour.
   Follow the 1 on its way, and hear how all come home. *)
val start = [1, 2, 3, 4, 5, 6]

fun trade (a :: b :: rest) = b :: a :: trade rest
  | trade rest = rest

fun tradeInside [] = []
  | tradeInside (first :: rest) = first :: trade rest

fun bell 1 = "\027[31m1\027[0m"
  | bell n = Int.toString n

fun ring (change, next, row) =
  let val new = change row in
    print (String.concatWith " " (map bell new) ^ "\n");
    if new = start then () else ring (next, change, new)
  end

val () = ring (trade, tradeInside, start)
