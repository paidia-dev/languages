// A small language for the beat of a song: a type says what there is in it, and
// `play` says what each of its words means.
type Beat =
    | Hit
    | Rest of int
    | Then of Beat list
    | Times of int * Beat

let rec play beat =
    match beat with
    | Hit -> "●"
    | Rest steps -> String.replicate steps "·"
    | Then beats -> beats |> List.map play |> String.concat ""
    | Times(n, beat) -> String.replicate n (play beat)

let every steps = Then [ Hit; Rest(steps - 1) ]

let song =
    [ "hat", Times(8, every 2)
      "snare", Times(2, Then [ Rest 4; every 4 ])
      "bass", Then [ every 4; Rest 3; Hit; Rest 2; every 6 ] ]

for drum, beat in song do
    printfn "%-6s%s" drum (play beat)
