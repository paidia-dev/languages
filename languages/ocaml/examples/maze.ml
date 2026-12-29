(* The way out of a maze, from s to e. [search] tries all directions from
   each place, and comes back from those that lead nowhere. *)
let way_out plan =
  let maze = Array.map Bytes.of_string plan in
  let rec search row column =
    let mark c = Bytes.set maze.(row) column c in
    match Bytes.get maze.(row) column with
    | 'e' -> true
    | '#' | 'o' | '.' -> false
    | _ ->
        mark 'o';
        let found =
          search (row - 1) column || search row (column + 1)
          || search (row + 1) column || search row (column - 1) in
        if not found then mark '.';
        found in
  let draw = function
    | '#' -> print_string "██"
    | 'o' -> print_string "\027[32m● \027[0m"
    | '.' -> print_string "· "
    | c -> Printf.printf "%c " c in
  if not (search 1 1) then print_endline "There is no way:";
  Array.iter (fun row -> Bytes.iter draw row; print_newline ()) maze

let () = way_out [|
  "#################";
  "#s#     #       #";
  "# ### # # ### ###";
  "#   # # #   #   #";
  "### # # ####### #";
  "# #   #     #   #";
  "# ######### # # #";
  "#             #e#";
  "#################" |]
