let () =
  Check.equal "two steps higher" ~print:(String.concat " ")
    ~expected:[ "D"; "F#"; "A" ]
    (fun () -> move 2 [ "C"; "E"; "G" ])
let () = Check.holds "after twelve steps the notes come again" (fun () -> move 12 notes = notes)
let () =
  Check.property "down again gives the tune"
    QCheck.(pair (int_range (-30) 30) (list (oneofl notes)))
    (fun (steps, tune) -> move (-steps) (move steps tune) = tune)
