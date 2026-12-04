(* Recursion on lists, by pattern matching. *)
fun sum [] = 0
  | sum (x :: xs) = x + sum xs

fun rev xs =
  let
    fun go [] acc = acc
      | go (y :: ys) acc = go ys (y :: acc)
  in
    go xs []
  end

val numbers = [1, 2, 3, 4, 5]
val total = sum numbers
val backwards = rev numbers
val squares = List.map (fn n => n * n) numbers

val () = print ("sum = " ^ Int.toString total ^ "\n")
