(* An ordinary reference may be returned. *)
let make () = ref 0

(* A local one may not: it lives in the function's stack frame, which is gone
   when the function returns. *)
let counter () =
  let r = local_ ref 0 in
  incr r;
  r
