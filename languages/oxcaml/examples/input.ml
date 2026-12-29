(* The pace of a run. The input has the time of each kilometre, a line
   each, such as 5:12. The first argument names the run. *)
let rec read () =
  match Scanf.sscanf (read_line ()) " %d:%d" (fun m s -> (60 * m) + s) with
  | time -> time :: read ()
  | exception End_of_file -> []

let clock seconds = Printf.sprintf "%d:%02d" (seconds / 60) (seconds mod 60)
let title = if Array.length Sys.argv > 1 then Sys.argv.(1) else "The run"

let () =
  let times = read () in
  let total = List.fold_left ( + ) 0 times in
  let mean = total / List.length times in
  Printf.printf "%s: %d km in %s\n" title (List.length times) (clock total);
  Printf.printf "On average %s for a kilometre\n" (clock mean);
  let line n time =
    Printf.printf "%2d %s %s\n" (n + 1) (clock time)
      (String.make (time / 12) (if time < mean then '=' else '-')) in
  List.iteri line times
