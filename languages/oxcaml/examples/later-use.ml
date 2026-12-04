(* The modes of a function follow from the whole file. [apply] does not say
   that [f] and [x] may be local; the call in [total], further down, does,
   and the types show what was inferred. *)
let apply f x =
  let r = f x in
  r

let rec length (local_ xs : int list) =
  match xs with [] -> 0 | _ :: rest -> 1 + length rest

let total () =
  let n = apply length (stack_ [ 1; 2; 3 ]) in
  n

let () = print_endline (string_of_int (total ()))
