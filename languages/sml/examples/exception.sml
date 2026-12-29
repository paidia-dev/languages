(* An exception that nothing handles ends the program. This lift is asked
   for a floor that the house does not have. *)
exception NoSuchFloor of int

val top = 7

fun ride floor =
  if floor < 0 orelse floor > top then raise NoSuchFloor floor
  else print ("Floor " ^ Int.toString floor ^ ", doors open.\n")

val () = app ride [3, 0, 7]
val () = ride 13
val () = print "Nobody hears this.\n"
