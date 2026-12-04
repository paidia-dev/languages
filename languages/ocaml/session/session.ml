type kind = Error | Warning | Alert
type place = { line : int; column : int; end_line : int; end_column : int }
type diagnostic = { kind : kind; place : place option; message : string }

type phrase = {
  place : place;
  printed : string;
  stdout : string;
  stderr : string;
  diagnostics : diagnostic list;
  ok : bool;
}

let place_of (loc : Location.t) =
  let line (p : Lexing.position) = p.pos_lnum
  and column (p : Lexing.position) = p.pos_cnum - p.pos_bol in
  (* A line before the first is the hidden code's (see [run]'s [first_line]);
     [Location.none] has no offset. *)
  if loc.loc_start.pos_cnum < 0 then None
  else
    Some
      {
        line = line loc.loc_start;
        column = column loc.loc_start;
        end_line = line loc.loc_end;
        end_column = column loc.loc_end;
      }

(* The toplevel names weak type variables from a counter that never goes
   back ('_weak1, '_weak2, ...), so a run would print '_weak5 after a few
   typechecks where its prose says '_weak1. Within a run or a typecheck,
   each is renamed by its first appearance, from '_weak1. *)
let weak = Hashtbl.create 8

let is_digit = function '0' .. '9' -> true | _ -> false

let renumber s =
  let n = String.length s and b = Buffer.create (String.length s) in
  let prefix = "'_weak" in
  let p = String.length prefix in
  let rec go i =
    if i >= n then ()
    else if
      i + p < n && String.sub s i p = prefix && is_digit s.[i + p]
    then begin
      let j = ref (i + p) in
      while !j < n && is_digit s.[!j] do
        incr j
      done;
      let k = String.sub s (i + p) (!j - i - p) in
      let m =
        match Hashtbl.find_opt weak k with
        | Some m -> m
        | None ->
            let m = Hashtbl.length weak + 1 in
            Hashtbl.add weak k m;
            m
      in
      Buffer.add_string b (prefix ^ string_of_int m);
      go !j
    end
    else begin
      Buffer.add_char b s.[i];
      go (i + 1)
    end
  in
  go 0;
  Buffer.contents b

(* Every error and warning reaches the compiler's report printer, the
   toplevel's own included. This one records the report instead of printing
   it, with the message as the batch compiler words it, less the place,
   which the cell shows in its own way. *)
let reports = ref []

let recording_printer : Location.report_printer =
  let batch = Location.batch_mode_printer in
  let no_loc _ _ _ _ = () in
  {
    batch with
    pp_main_loc = no_loc;
    pp_submsg_loc = no_loc;
    pp =
      (fun self _ppf (report : Location.report) ->
        let message = Format.asprintf "%a" (batch.pp self) report in
        let kind =
          match report.kind with
          | Report_error | Report_warning_as_error _ | Report_alert_as_error _
            ->
              Error
          | Report_warning _ -> Warning
          | Report_alert _ -> Alert
        in
        reports :=
          {
            kind;
            place = place_of report.main.loc;
            message = renumber (String.trim message);
          }
          :: !reports);
  }

let initial = ref None

let start () =
  (Location.report_printer := fun () -> recording_printer);
  initial := Some (!Toploop.toplevel_env, Warnings.backup ())

let reset () =
  Hashtbl.reset weak;
  match !initial with
  | Some (env, warnings) ->
      Toploop.toplevel_env := env;
      Warnings.restore warnings
  | None -> invalid_arg "Session.reset: Session.start has not run"

(* The phrases up to the first syntax error, which comes last. The code ends
   with ";;" so that its last phrase needs none. The first line of [code] is
   line [1 - first_line]: the compiler's messages count from the line after
   the hidden code before the reader's. *)
let parse ~first_line code =
  let lexbuf = Lexing.from_string (code ^ "\n;;") in
  Location.init lexbuf "";
  let from_code (p : Lexing.position) = { p with pos_lnum = 1 - first_line } in
  lexbuf.lex_start_p <- from_code lexbuf.lex_start_p;
  lexbuf.lex_curr_p <- from_code lexbuf.lex_curr_p;
  Location.input_lexbuf := Some lexbuf;
  let rec go acc =
    match !Toploop.parse_toplevel_phrase lexbuf with
    | phrase -> go (Ok phrase :: acc)
    | exception End_of_file -> List.rev acc
    | exception exn -> List.rev (Stdlib.Error (exn, lexbuf.lex_curr_p) :: acc)
  in
  go []

(* The place a structure covers, from its first item to its last. *)
let span (structure : Parsetree.structure) =
  match structure with
  | [] -> Location.none
  | first :: _ ->
      let last = List.nth structure (List.length structure - 1) in
      { first.pstr_loc with loc_end = last.pstr_loc.loc_end }

(* A phrase of several structure items runs item by item, so that each
   definition gets its own answer; with [structure], it runs at once. *)
let items ~structure : Parsetree.toplevel_phrase -> _ = function
  | Ptop_def (_ :: _ as definitions) when structure ->
      [ (span definitions, Parsetree.Ptop_def definitions) ]
  | Ptop_def definitions ->
      List.map
        (fun (item : Parsetree.structure_item) ->
          (item.pstr_loc, Parsetree.Ptop_def [ item ]))
        definitions
  | Ptop_dir directive as phrase -> [ (directive.pdir_loc, phrase) ]

(* The phrases as the structures of a compiled file: the definitions between
   two directives (or the ends) are one, whether ";;" separates them or not.
   An expression that ends a structure is split off, to run after the rest:
   the toplevel prints the value of a phrase that is one expression, and
   only the signature of one that is more. Each comes with whether it is
   such an expression, which runs only if the structure before it did. *)
let structures phrases =
  let push acc ~tail = function
    | [] -> acc
    | definitions ->
        (Ok (Parsetree.Ptop_def (List.rev definitions)), tail) :: acc
  in
  (* [pending] is a structure's items, the last first. *)
  let close acc = function
    | ({ Parsetree.pstr_desc = Pstr_eval _; _ } as last) :: (_ :: _ as before)
      ->
        push (push acc ~tail:false before) ~tail:true [ last ]
    | pending -> push acc ~tail:false pending
  in
  let rec go acc pending = function
    | Ok (Parsetree.Ptop_def definitions) :: rest ->
        go acc (List.rev_append definitions pending) rest
    | other :: rest -> go ((other, false) :: close acc pending) [] rest
    | [] -> List.rev (close acc pending)
  in
  go [] [] phrases

let run ~print ~structure ~first_line ~output ~on_start ~on_phrase code =
  let answer loc f =
    reports := [];
    Location.reset ();
    on_start
      (Option.value (place_of loc)
         ~default:{ line = 1; column = 0; end_line = 1; end_column = 0 });
    let buffer = Buffer.create 80 in
    let ppf = Format.formatter_of_buffer buffer in
    let ok =
      try f ppf
      with exn ->
        Location.report_exception ppf exn;
        false
    in
    Format.pp_print_flush ppf ();
    let stdout, stderr = output () in
    let place =
      Option.value (place_of loc)
        ~default:{ line = 1; column = 0; end_line = 1; end_column = 0 }
    in
    let ok = ok && not (List.exists (fun d -> d.kind = Error) !reports) in
    on_phrase
      {
        place;
        printed = renumber (Buffer.contents buffer);
        stdout;
        stderr;
        diagnostics = List.rev !reports;
        ok;
      };
    ok
  in
  (* Whether the structure just run did, for the expression that ends it. *)
  let ran = ref true in
  List.iter
    (fun (phrase, tail) ->
      if not (tail && not !ran) then
        match phrase with
        | Ok phrase ->
            ran := true;
            List.iter
              (fun (loc, item) ->
                let ok =
                  answer loc (fun ppf ->
                      Toploop.execute_phrase print ppf
                        (Toploop.preprocess_phrase ppf item))
                in
                ran := !ran && ok)
              (items ~structure phrase)
        | Stdlib.Error (exn, (at : Lexing.position)) ->
            let loc = { Location.none with loc_start = at; loc_end = at } in
            ignore (answer loc (fun _ -> raise exn) : bool))
    (let phrases = parse ~first_line code in
     if structure then structures phrases
     else List.map (fun phrase -> (phrase, false)) phrases)
