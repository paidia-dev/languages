type part = Code | Tests

(* A message on one line: the compiler breaks its own over several. *)
let one_line s =
  String.split_on_char '\n' s
  |> List.map String.trim
  |> List.filter (( <> ) "")
  |> String.concat " "

let strip prefix s =
  if String.starts_with ~prefix s then
    String.sub s (String.length prefix) (String.length s - String.length prefix)
  else s

let problem (p : Session.phrase) =
  let first kind =
    List.find_opt (fun (d : Session.diagnostic) -> d.kind = kind) p.diagnostics
  in
  match (p.exited, first Error, p.ok, first Warning) with
  | Some status, _, _, _ -> Some (Printf.sprintf "The program ended with exit status %d." status)
  | None, Some d, _, _ -> Some (strip "Error: " (one_line d.message))
  | None, None, false, _ -> Some (one_line (String.trim p.printed))
  | None, None, true, Some d -> Some (one_line d.message)
  | None, None, true, None -> None

let run ~session ~structure ~first_line ~output ~exited ~on_start ~on_phrase
    ~code ~tests =
  Session.within session @@ fun () ->
  Check.reset ();
  Check.exited := exited;
  ignore (output () : string * string);
  Session.run ~print:true ~structure ~first_line ~ends:true ~output ~exited
    ~on_start:(on_start Code) ~on_phrase:(on_phrase Code) code;
  Option.map
    (fun tests ->
      (* Only the checks' verdicts count, not Check calls in the reader's code. *)
      Check.reset ();
      let verdicts = ref [] and seen = ref 0 in
      Session.run ~print:false ~structure ~first_line:0 ~ends:false ~output
        ~exited
        ~on_start:(on_start Tests)
        ~on_phrase:(fun phrase ->
          on_phrase Tests phrase;
          let all = Check.verdicts () in
          let fresh = List.filteri (fun i _ -> i >= !seen) all in
          seen := List.length all;
          verdicts := List.rev_append fresh !verdicts;
          match (fresh, phrase.ok && phrase.exited = None, problem phrase) with
          | [], false, Some detail ->
              verdicts :=
                {
                  Check.name = "A check could not run";
                  passed = false;
                  detail;
                  values = None;
                }
                :: !verdicts
          | _ -> ())
        tests;
      List.rev !verdicts)
    tests
