(* How many seats does each party get? The input has a party and its votes
   on each line; the argument says how many seats there are, or ten.
   Each seat goes to the party with the most votes for each seat it then
   has: the rule of Victor d'Hondt, which many parliaments use. *)
type party = { name : string; votes : int; mutable seats : int }

let rec read parties =
  match Scanf.sscanf (read_line ()) " %s %d" (fun a b -> (a, b)) with
  | name, votes -> read ({ name; votes; seats = 0 } :: parties)
  | exception End_of_file -> List.rev parties

let seats = if Array.length Sys.argv > 1 then int_of_string Sys.argv.(1) else 10

let () =
  let parties = read [] in
  let share p = float_of_int p.votes /. float_of_int (p.seats + 1) in
  let better a b = if share b > share a then b else a in
  for _ = 1 to seats do
    let winner = List.fold_left better (List.hd parties) parties in
    winner.seats <- winner.seats + 1
  done;
  let line p =
    let bar = String.concat "" (List.init p.seats (fun _ -> "●")) in
    Printf.printf "%-8s%2d %s\n" p.name p.seats bar in
  List.iter line parties
