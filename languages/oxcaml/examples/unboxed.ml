(* A [float#] is a number, not a pointer to one: compiled, it lives in
   a register, and computing with it allocates nothing. *)
module F = Stdlib_upstream_compatible.Float_u

let hypotenuse (a : float#) (b : float#) : float# =
  F.sqrt (F.add (F.mul a a) (F.mul b b))

let () = Printf.printf "%g\n" (F.to_float (hypotenuse #3. #4.))
