(* A type error: SML never makes a text of a number by itself. The last
   line wants Int.toString left. *)
val seats = 240
val left = seats - 198

val sign = "Seats left: " ^ left
