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
  exited : int option;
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
   typechecks where its prose says '_weak1. Within an environment,
   each is renamed by its first appearance, from '_weak1. *)
let weak = ref (Hashtbl.create 8)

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
        match Hashtbl.find_opt !weak k with
        | Some m -> m
        | None ->
            let m = Hashtbl.length !weak + 1 in
            Hashtbl.add !weak k m;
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

(* A printer that a phrase installed: its name, which the environment of that
   phrase gives its meaning, and the value there of the function, or of the
   module it is in, if the program defined it. *)
type printer = {
  name : Longident.t;
  path : Path.t;
  env : Env.t;
  value : (string * Obj.t) option;
}

type environment = {
  types : Env.t;
  mutable values : (string * Obj.t) list;
  installed : printer list;  (** The last one first. *)
  warnings : Warnings.state;
  flags : bool list;
  limits : int list;
  weak_names : (string, int) Hashtbl.t;
  directory : string;
}

(* What the directives #labels, #principal and #rectypes, #print_depth and
   #print_length set. *)
let flags = Clflags.[ classic; principal; recursive_types ]
let limits = Toploop.[ max_printer_depth; max_printer_steps ]
let printers = ref []

(* The toplevel has one table of values for every environment, by name. *)
let value_of env id =
  let path = Path.Pident id in
  List.find_map
    (fun (address, eval) ->
      match address path env with
      | exception Not_found -> None
      | (_ : Env.address) -> Some (Translmod.toplevel_name id, eval env path))
    [
      (Env.find_value_address, Toploop.eval_value_path);
      (Env.find_constructor_address, Toploop.eval_extension_path);
      (Env.find_module_address, Toploop.eval_module_path);
      (Env.find_class_address, Toploop.eval_class_path);
    ]

let set_value (name, value) = Toploop.setvalue name value

(* The toplevel has one list of printers too, and shows it to nobody: a
   directive puts one there and another takes it away. *)
let direct directive p =
  Toploop.toplevel_env := p.env;
  Option.iter set_value p.value;
  directive (Format.make_formatter (fun _ _ _ -> ()) ignore) p.name

let enter e =
  List.iter (direct Topdirs.dir_install_printer) (List.rev e.installed);
  printers := e.installed;
  Toploop.toplevel_env := e.types;
  List.iter set_value e.values;
  (* From here on only the toplevel has them. In JavaScript a function that a
     phrase defines holds what runs after the phrase, and so [e]: each cell
     would keep all that the ones before it defined. *)
  e.values <- [];
  Warnings.restore e.warnings;
  List.iter2 ( := ) flags e.flags;
  List.iter2 ( := ) limits e.limits;
  weak := e.weak_names;
  (* The program may have removed it. *)
  try Sys.chdir e.directory with Sys_error _ -> ()

let current ~values =
  {
    types = !Toploop.toplevel_env;
    values;
    installed = !printers;
    warnings = Warnings.backup ();
    flags = List.map ( ! ) flags;
    limits = List.map ( ! ) limits;
    weak_names = !weak;
    directory = Sys.getcwd ();
  }

let initial = ref None
let sessions = Hashtbl.create 8

let start () =
  (Location.report_printer := fun () -> recording_printer);
  (* OxCaml's alert on [Effect.perform] is about js_of_ocaml without
     [--effects=cps]; with it, effects work here. Nor does Merlin tell it
     (../lsp/lsp.ml). *)
  Warnings.parse_alert_option "-unsafe_effects";
  initial := Some (current ~values:[])

let fresh () =
  match !initial with
  | Some e -> { e with weak_names = Hashtbl.create 8 }
  | None -> invalid_arg "Session.within: Session.start has not run"

(* Takes the environment that [enter] and the phrases since made out of the
   toplevel, whose table then holds none of its values. *)
let leave () =
  let env = !Toploop.toplevel_env in
  let e =
    current
      ~values:(List.filter_map (value_of env) (Env.diff (fresh ()).types env))
  in
  List.iter (direct Topdirs.dir_remove_printer) e.installed;
  List.iter (fun (name, _) -> set_value (name, Obj.repr ())) e.values;
  e

let within name f =
  let kept = Option.bind name (Hashtbl.find_opt sessions) in
  enter (match kept with Some e -> e | None -> fresh ());
  Fun.protect f ~finally:(fun () ->
      let e = leave () in
      Option.iter (fun name -> Hashtbl.replace sessions name e) name)

let forget = function
  | Some name -> Hashtbl.remove sessions name
  | None -> Hashtbl.reset sessions

(* Keeps [printers] true after a directive that changed them. *)
let note : Parsetree.toplevel_phrase -> unit = function
  | Ptop_dir
      {
        pdir_name = { txt; _ };
        pdir_arg = Some { pdira_desc = Pdir_ident name; _ };
        _;
      } -> (
      let env = !Toploop.toplevel_env in
      match (txt, Env.find_value_by_name name env) with
      | exception Not_found -> ()
      | "install_printer", (path, _) ->
          let value = value_of env (Path.head path) in
          printers := { name; path; env; value } :: !printers
      | "remove_printer", (path, _) ->
          let rec remove = function
            | [] -> []
            | p :: rest when Path.same p.path path -> rest
            | p :: rest -> p :: remove rest
          in
          printers := remove !printers
      | _ -> ())
  | _ -> ()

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

(* OxCaml's native compiler checks that a function with [@zero_alloc] allocates
   nothing; its bytecode, which runs here, takes the attribute unchecked. *)
let warn_unchecked phrase =
  let claims : Parsetree.payload -> bool = function
    | PStr
        [
          {
            pstr_desc =
              Pstr_eval
                ( {
                    pexp_desc =
                      ( Pexp_ident { txt = Lident word; _ }
                      | Pexp_apply
                          ({ pexp_desc = Pexp_ident { txt = Lident word; _ }; _ }, _)
                        );
                    _;
                  },
                  _ );
            _;
          };
        ] ->
        word <> "assume" && word <> "ignore"
    | _ -> true
  in
  let attribute _ (a : Parsetree.attribute) =
    if
      (a.attr_name.txt = "zero_alloc" || a.attr_name.txt = "ocaml.zero_alloc")
      && claims a.attr_payload
    then
      Location.alert ~kind:"unchecked" a.attr_loc
        "zero_alloc is not checked here: only the native compiler does that."
  in
  let iterator = { Ast_iterator.default_iterator with attribute } in
  match (phrase : Parsetree.toplevel_phrase) with
  | Ptop_def definitions -> iterator.structure iterator definitions
  | Ptop_dir _ -> ()

let run ~print ~structure ~first_line ~ends ~output ~exited ~on_start ~on_phrase
    code =
  (* The status the program ended itself with, if it did. *)
  let ended = ref None and left = ref false in
  let last = ref Location.none in
  let answer ?(quiet = false) loc f =
    last := loc;
    reports := [];
    Location.reset ();
    if not quiet then
      on_start
        (Option.value (place_of loc)
           ~default:{ line = 1; column = 0; end_line = 1; end_column = 0 });
    let buffer = Buffer.create 80 in
    let ppf = Format.formatter_of_buffer buffer in
    let environment = !Toploop.toplevel_env in
    let ok =
      match f ppf with
      | ok -> ok
      (* A directive that failed, which has said why, or #quit. *)
      | exception Compenv.Exit_with_status 125 -> false
      | exception Compenv.Exit_with_status status ->
          ended := Some status;
          true
      | exception exn ->
          Location.report_exception ppf exn;
          false
    in
    Format.pp_print_flush ppf ();
    let stdout, stderr = output () in
    let status = exited () in
    if status <> None then begin
      ended := status;
      left := true;
      (* Nor what the exception that stopped the program would print. *)
      Buffer.clear buffer;
      Toploop.toplevel_env := environment
    end;
    let place =
      Option.value (place_of loc)
        ~default:{ line = 1; column = 0; end_line = 1; end_column = 0 }
    in
    let ok =
      match !ended with
      | Some status -> status = 0
      | None -> ok && not (List.exists (fun d -> d.kind = Error) !reports)
    in
    let printed = renumber (Buffer.contents buffer) in
    if not (quiet && ok && printed ^ stdout ^ stderr = "") then
      on_phrase
        {
          place;
          printed;
          stdout;
          stderr;
          diagnostics = List.rev !reports;
          ok;
          exited = !ended;
        };
    ok
  in
  (* Whether the structure just run did, for the expression that ends it. *)
  let ran = ref true in
  List.iter
    (fun (phrase, tail) ->
      if not ((ends && !ended <> None) || (tail && not !ran)) then
        match phrase with
        | Ok phrase ->
            ran := true;
            List.iter
              (fun (loc, item) ->
                if not (ends && !ended <> None) then begin
                  ended := None;
                  let ok =
                    answer loc (fun ppf ->
                        if structure then warn_unchecked item;
                        Toploop.execute_phrase print ppf
                          (Toploop.preprocess_phrase ppf item))
                  in
                  if ok then note item;
                  ran := !ran && ok
                end)
              (items ~structure phrase)
        | Stdlib.Error (exn, (at : Lexing.position)) ->
            let loc = { Location.none with loc_start = at; loc_end = at } in
            ignore (answer loc (fun _ -> raise exn) : bool))
    (let phrases = parse ~first_line code in
     if structure then structures phrases
     else List.map (fun phrase -> (phrase, false)) phrases);
  (* What the program gave [at_exit], each function once: an [exit] has called
     them already. *)
  if not !left then
    ignore
      (answer ~quiet:true !last (fun ppf ->
           match Stdlib.do_at_exit () with
           | () -> true
           | exception exn ->
               Toploop.print_exception_outcome ppf exn;
               false)
        : bool)
