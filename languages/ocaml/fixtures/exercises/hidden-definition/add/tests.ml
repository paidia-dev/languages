let () = Check.equal "adds" ~print:string_of_int ~expected:3 (fun () -> add 1 2)

let () =
  Check.property "commutes"
    QCheck.(pair nat_small nat_small)
    (fun (a, b) -> add a b = add b a)
