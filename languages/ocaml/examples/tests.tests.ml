let () = Check.equal "sums a list" ~print:string_of_int ~expected:6 (fun () -> sum [ 1; 2; 3 ])
let () = Check.holds "the sum of nothing is zero" (fun () -> sum [] = 0)
let () = Check.property "order does not matter" QCheck.(list nat_small) (fun l -> sum l = sum (List.rev l))
