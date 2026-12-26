(* The standard input, a number a line, and the arguments after the program's name. *)
let rec total sum =
  match read_line () with
  | line -> total (sum +. float_of_string line)
  | exception End_of_file -> sum

let title = if Array.length Sys.argv > 1 then Sys.argv.(1) else "Sum"
let () = Printf.printf "%s: %g\n" title (total 0.)
