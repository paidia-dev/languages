(* An exception that nothing handles ends the program. *)
exception Negative of int

fun checked n = if n < 0 then raise Negative n else n

val fine = checked 3
val () = print "before\n"
val bad = checked ~1
val () = print "never printed\n"
