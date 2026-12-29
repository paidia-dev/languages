(* Why is a piano always a little out of tune? Its twelve steps are all the
   same, so no chord is quite pure. A [float#] is a number itself and not a
   pointer to one: the computer keeps it in a register. *)
module F = Stdlib_upstream_compatible.Float_u

(* How far apart two notes are, in hundredths of a step. *)
let cents (ratio : float#) : float# =
  F.mul #1200. (F.log2 ratio)

let compare_with name steps (pure : float#) =
  let off = F.sub (F.of_float (100. *. float steps)) (cents pure) in
  let bar = String.make (abs (Float.to_int (F.to_float off))) '#' in
  Printf.printf "%-13s%+6.1f %s\n" name (F.to_float off) bar

let () =
  print_endline "Against the pure notes, in cents:";
  compare_with "minor third" 3 (F.div #6. #5.);
  compare_with "major third" 4 (F.div #5. #4.);
  compare_with "fourth" 5 (F.div #4. #3.);
  compare_with "fifth" 7 (F.div #3. #2.);
  compare_with "major sixth" 9 (F.div #5. #3.);
  compare_with "octave" 12 #2.
