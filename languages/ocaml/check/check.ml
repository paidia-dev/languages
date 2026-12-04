type verdict = { name : string; passed : bool; detail : string }

let recorded = ref []
let reset () = recorded := []
let verdicts () = List.rev !recorded

let on_start = ref (fun (_ : string) -> ())

let record name passed detail =
  recorded := { name; passed; detail } :: !recorded

let raised = function
  | Failure message when message = "not implemented" -> "not implemented yet"
  | exn -> "raised " ^ Printexc.to_string exn

let equal ?print ?(eq = ( = )) name ~expected f =
  !on_start name;
  (* eq and print can raise too (= on functions does), so each is guarded,
     and the failure stays under the check's own name. *)
  let describe actual =
    match print with
    | Some print -> (
        match
          Printf.sprintf "expected %s, got %s" (print expected) (print actual)
        with
        | detail -> detail
        | exception exn -> raised exn)
    | None -> "got another value than expected"
  in
  match f () with
  | exception exn -> record name false (raised exn)
  | actual -> (
      match eq actual expected with
      | true -> record name true ""
      | false -> record name false (describe actual)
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
