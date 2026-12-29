(* A vault lends its key for one
   call. [local_] is a promise to
   keep no copy, and the compiler
   checks it. *)
type key = { shift : int }

let with_key (use : local_ key -> 'a) =
  let key = stack_ { shift = 13 } in
  use key [@nontail]

let turn shift = function
  | 'a' .. 'z' as c ->
      Char.chr (97 + ((Char.code c - 97 + shift) mod 26))
  | c -> c

let read text =
  with_key (fun key -> String.map (turn key.shift) text)

let found = "gur gernfher vf haqre gur byq bnx"
let () = Printf.printf "%s\n%s\n" found (read found)

(* To steal the key, take away the brackets round this line:
let stolen = with_key (fun key -> key) *)
