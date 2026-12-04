(* A site's native run of an exercise's checks, with the Check library. *)
let add a b = a + b

let () =
  Check.equal "adds" ~print:string_of_int ~expected:3 (fun () -> add 1 2);
  Check.holds "zero" (fun () -> add 0 0 = 0);
  Check.property "commutes"
    QCheck.(pair nat_small nat_small)
    (fun (a, b) -> add a b = add b a);
  Check.holds "fails" (fun () -> false);
  List.iter
    (fun (v : Check.verdict) ->
      Printf.printf "%s %s\n" (if v.passed then "pass" else "fail") v.name)
    (Check.verdicts ())
