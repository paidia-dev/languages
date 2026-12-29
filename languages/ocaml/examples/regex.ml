(* What programs do with a pattern such as "a|b*", in twenty lines. *)
type pattern =
  | Nothing                        (* matches no text at all *)
  | Empty                          (* the text without letters *)
  | Letter of char * char          (* one letter, from this to that *)
  | Either of pattern * pattern
  | Then of pattern * pattern
  | Many of pattern

let rec may_end = function
  | Nothing | Letter _ -> false
  | Empty | Many _ -> true
  | Either (p, q) -> may_end p || may_end q
  | Then (p, q) -> may_end p && may_end q

(* The pattern that is left once the letter [c] has been read. *)
let rec after c = function
  | Nothing | Empty -> Nothing
  | Letter (first, last) ->
      if first <= c && c <= last then Empty else Nothing
  | Either (p, q) -> Either (after c p, after c q)
  | Then (p, q) when may_end p ->
      Either (Then (after c p, q), after c q)
  | Then (p, q) -> Then (after c p, q)
  | Many p as many -> Then (after c p, many)

let matches pattern text =
  may_end (String.fold_left (fun p c -> after c p) pattern text)

(* A time of the day: 7:30 and 19:05, but not 24:00 or 9:5. *)
let time =
  let teens = Then (Letter ('0', '1'), Letter ('0', '9')) in
  let twenties = Then (Letter ('2', '2'), Letter ('0', '3')) in
  let hour = Either (Letter ('0', '9'), Either (teens, twenties)) in
  let minute = Then (Letter ('0', '5'), Letter ('0', '9')) in
  Then (hour, Then (Letter (':', ':'), minute))

let answers =
  List.map (fun text -> (text, matches time text))
    [ "7:30"; "19:05"; "24:00"; "9:5" ]
