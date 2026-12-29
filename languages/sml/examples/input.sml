(* The input is the field below the code: here a name, then a number a line. *)
fun total sum =
  case TextIO.inputLine TextIO.stdIn of
    NONE => sum
  | SOME line => total (sum + getOpt (Int.fromString line, 0))

val name = getOpt (TextIO.inputLine TextIO.stdIn, "world\n")
val sum = total 0

val () = print ("Hello, " ^ name)
