(* Your code: the tests of the exercise are added after it.
   [move steps tune] sings a tune some steps higher, or lower. *)
let notes = [ "C"; "C#"; "D"; "D#"; "E"; "F"; "F#"; "G"; "G#"; "A"; "A#"; "B" ]

let move steps tune =
  let higher note =
    let place = Option.get (List.find_index (String.equal note) notes) in
    List.nth notes ((((place + steps) mod 12) + 12) mod 12) in
  List.map higher tune
