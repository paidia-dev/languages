(* A poem that hides a word: read the first letter of each line. Write one
   of your own into the field below the code. *)
fun hidden () =
  case TextIO.inputLine TextIO.stdIn of
    NONE => ""
  | SOME "\n" => hidden ()
  | SOME line =>
      let val first = String.substring (line, 0, 1) in
        print ("[" ^ first ^ "]" ^ String.extract (line, 1, NONE));
        first ^ hidden ()
      end

val word = hidden ()
