let hands = QCheck.Print.(list (list string))
let () =
  Check.equal "deals in turn" ~print:hands
    ~expected:[ [ "ace"; "ten" ]; [ "king"; "nine" ] ]
    (fun () -> deal 2 [ "ace"; "king"; "ten"; "nine" ])
let () = Check.holds "without cards every hand is empty" (fun () -> deal 3 [] = [ []; []; [] ])
let () =
  Check.property "no card gets lost"
    QCheck.(pair (int_range 1 6) (list nat_small))
    (fun (n, cards) -> List.sort compare (List.concat (deal n cards)) = List.sort compare cards)
