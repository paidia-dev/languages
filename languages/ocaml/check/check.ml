type verdict = {
  name : string;
  passed : bool;
  detail : string;
  values : (string * string) option;
}

let recorded = ref []
let reset () = recorded := []
let verdicts () = List.rev !recorded

let on_start = ref (fun (_ : string) -> ())

let record ?values name passed detail =
  recorded := { name; passed; detail; values } :: !recorded

let exited = ref (fun () : int option -> None)

let raised exn =
  match (!exited (), exn) with
  | Some status, _ -> Printf.sprintf "ended with exit status %d" status
  | None, Failure message when message = "not implemented" ->
      "not implemented yet"
  | None, exn -> "raised " ^ Printexc.to_string exn

let equal ?print ?(eq = ( = )) name ~expected f =
  !on_start name;
  (* eq and print can raise too (= on functions does), so each is guarded,
     and the failure stays under the check's own name. *)
  let differ actual =
    match print with
    | Some print -> (
        match (print expected, print actual) with
        | values -> record ~values name false ""
        | exception exn -> record name false (raised exn))
    | None -> record name false "got another value than expected"
  in
  match f () with
  | exception exn -> record name false (raised exn)
  | actual -> (
      match eq actual expected with
      | true -> record name true ""
      | false -> differ actual
      | exception exn -> record name false (raised exn))

let holds name f =
  !on_start name;
  match f () with
  | true -> record name true ""
  | false -> record name false "does not hold"
  | exception exn -> record name false (raised exn)

let property ?(count = 100) name arb law =
  !on_start name;
  let test = QCheck.Test.make ~count ~name arb law in
  match QCheck.Test.check_exn ~rand:(Random.State.make [| 0 |]) test with
  | () -> record name true ""
  | exception QCheck.Test.Test_fail (_, counterexample :: _) ->
      record name false ("fails for " ^ counterexample)
  | exception QCheck.Test.Test_fail (_, []) -> record name false "fails"
  | exception QCheck.Test.Test_error (_, _, exn, _) ->
      record name false (raised exn)
  | exception exn -> record name false (raised exn)
