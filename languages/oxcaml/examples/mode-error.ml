(* The vault lends its key for one call. *)
type key = { shift : int }

let with_key (use : local_ key -> 'a) =
  let key = stack_ { shift = 13 } in
  use key [@nontail]

(* The key may be used, *)
let shift = with_key (fun key -> key.shift)

(* but not kept: when the call is over, it is gone. *)
let stolen = with_key (fun key -> key)
