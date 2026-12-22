(* Abella's library (abella_lib) for the package's worker (../engine.ts): the
   global object `playgroundAbella'.

   The prover's whole state is a value here, a mark: [State.snapshot], which
   Abella makes for its own `undo', and how many names it has made up. Each
   function takes the mark it starts from
   and gives the mark after it, so that the worker keeps one mark per command
   of each document, steps back at no cost, and never mixes two documents.

   A document is checked as `abella FILE.thm' checks it: one command after the
   other, up to the first that fails. The interactive commands `undo', `#back'
   and `#reset' fail, as they do there.

   Offsets are in bytes of the UTF-8 text. What is structured goes out as the
   text of a JSON value. *)

open Js_of_ocaml
open Abella_lib
open Extensions
open Types

type any = Js.Unsafe.any

let inject = Js.Unsafe.inject

type mark = { snap : State.snap ; vars : int ; tyvars : int }

(* The state as it is now, and back to it. The names come with it (?4, _2), so
   that a text prints the same each time it is checked. *)
let marked () : any =
  Obj.magic
    { snap = State.snapshot () ; vars = !Term.varcount ;
      tyvars = !Term.tyvarcount }

let made vars tyvars =
  Term.varcount := vars ;
  Term.tyvarcount := tyvars

let reload (mark : any) =
  let { snap ; vars ; tyvars } : mark = Obj.magic mark in
  State.reload snap ;
  made vars tyvars

(* The names Abella made up before its first command. *)
let first_vars = !Term.varcount
let first_tyvars = !Term.tyvarcount

let text (v : any) : string = Js.to_string (Js.Unsafe.coerce v)
let int (v : any) : int = int_of_float (Js.float_of_number (Js.Unsafe.coerce v))
let json (v : Json.t) : any = inject (Js.string (Json.to_string v))
let strings l : Json.t = `List (List.map (fun s -> `String s) l)

(* The name of the document in Abella's paths: its directory holds the files. *)
let input = "main.thm"

(* The end of the time a command may take. Abella's normaliser calls [Term.poll]
   now and then (_abella/poll.patch); past the deadline that ends the command
   as Ctrl-C does natively. *)
let deadline = ref infinity
let stopped = ref false

let () =
  Term.poll :=
    fun () ->
      if Unix.gettimeofday () > !deadline then begin
        stopped := true ;
        raise Driver.Setup.UserInterrupt
      end

(* Nothing of the prover may go to the console. *)
let () =
  Sys_js.set_channel_flusher stdout ignore ;
  Sys_js.set_channel_flusher stderr ignore

(* A new session with the files beside the document, a list of [name, text]:
   the mark before the first command. *)
let start files =
  let files =
    match Json.from_string (text files) with
    | `List files ->
        List.map
          (function
            | `List [ `String name ; `String text ] -> (name, text)
            | _ -> failwith "start: a file is [name, text]")
          files
    | _ -> failwith "start: files are a list"
  in
  deadline := infinity ;
  made first_vars first_tyvars ;
  ignore (Session.init ~files ~welcome:false ~root:input ()) ;
  State.Undo.set_enabled false ;
  marked ()

(* The commands of a text, and what keeps the rest from being one. *)
let scan content =
  let { Session.commands ; error } = Session.scan_commands (text content) in
  json
    (`Assoc
      [ ( "commands",
          `List
            (List.map
               (fun { Session.text ; start = { offset ; line ; bol } ; _ } ->
                 `List
                   [ `Int offset ; `Int (offset + String.length text) ;
                     `Int line ; `Int bol ])
               commands) ) ;
        ( "error",
          match error with
          | None -> `Null
          | Some { message ; from_offset ; to_offset } ->
              `Assoc
                [ "message", `String message ; "from", `Int from_offset ;
                  "to", `Int to_offset ] ) ])

(* What the prover said since the last time: [severity, text] each. *)
let said () =
  List.filter_map
    (fun message ->
      if Output.json_field "type" message = "system_message" then
        Some
          (`List
            [ `String (Output.json_field "severity" message) ;
              `String (Output.json_field "message" message) ])
      else None)
    (Output.drain ())

let range_json ((first, last) : pos) : Json.t =
  if first == Lexing.dummy_pos || first.pos_fname <> input then `Null
  else `List [ `Int first.pos_cnum ; `Int last.pos_cnum ]

(* What is wrong in a file beside the document, with the place in it. *)
let within ((first, _) : pos) message =
  if first == Lexing.dummy_pos || first.pos_fname = input then message
  else
    Printf.sprintf "%s, line %d: %s"
      (Filename.basename first.pos_fname) first.pos_lnum message

(* A failure in its own words, without the place, which is apart. js_of_ocaml
   makes an exception of a full stack, which Abella tells as an error of its
   own. *)
let failure (error : Driver.processing_error) : string * string * Json.t =
  match error with
  | Parse_error pos -> ("parse", within pos "Syntax error.", range_json pos)
  | Syntax_error pos -> ("syntax", within pos "Syntax error.", range_json pos)
  | Type_error { pos ; actual ; expected ; kind } ->
      ( "type",
        within pos
        (match kind with
         | CArg ->
             Printf.sprintf
               "Typing error: expression has type %s but is used here with type %s."
               (Term.ty_to_string actual) (Term.ty_to_string expected)
         | CFun -> "Typing error: expression is applied to too many arguments."),
        range_json pos )
  | User_interrupt -> ("interrupt", "Interrupted.", `Null)
  | Runtime_error message when String.starts_with ~prefix:"Stack overflow" message ->
      ("stack", "", `Null)
  | Runtime_error message when String.starts_with ~prefix:"Out of memory" message ->
      ("memory", "", `Null)
  | (Module_parameter_error _ | Unification_error _ | Runtime_error _) as e ->
      ("error", Driver.processing_error_to_string e, `Null)

(* The scanner ends `#back' and `#reset' before their full stop. *)
let is_undo command =
  try
    match Lexer.token (Lexing.from_string command) with
    | Parser.BACK | Parser.RESET -> true
    | _ -> (
        let lexbuf = Lexing.from_string command in
        match (Parser.any_command_start Lexer.token lexbuf).el with
        | ACommand Undo -> true
        | _ -> false)
  with _ -> false

(* Runs one command from [mark], for [ms] milliseconds at most. *)
let run mark command offset line bol ms =
  reload mark ;
  ignore (Output.drain ()) ;
  Driver.Setup.mode := `interactive ;
  let command = text command in
  let outcome =
    if is_undo command then
      `Failed
        ( "error",
          "Cannot use interactive commands in non-interactive mode",
          `Null )
    else begin
      let lexbuf = Lexing.from_string command in
      lexbuf.lex_curr_p <-
        { pos_fname = input ; pos_lnum = int line ; pos_bol = int bol ;
          pos_cnum = int offset } ;
      lexbuf.lex_abs_pos <- int offset ;
      Driver.Setup.lexbuf := lexbuf ;
      stopped := false ;
      deadline := Unix.gettimeofday () +. (float_of_int (int ms) /. 1000.) ;
      let outcome =
        match Driver.process1 !Driver.processing_state with
        | Ok _ -> `Done
        | Error e -> `Failed (failure e)
        (* 1 in an open proof: [goals] tells of it *)
        | exception Driver.Setup.AbellaExit _ -> `Quit
        | exception Stack_overflow -> `Failed ("stack", "", `Null)
        | exception Out_of_memory -> `Failed ("memory", "", `Null)
        | exception e -> `Failed ("error", sorry e, `Null)
      in
      deadline := infinity ;
      if !stopped then `Failed ("time", "", `Null) else outcome
    end
  in
  let said = said () in
  let result status fields =
    json (`Assoc (("status", `String status) :: ("said", `List said) :: fields))
  in
  let result, mark =
    match outcome with
    | `Done -> (result "done" [], marked ())
    | `Quit -> (result "quit" [], mark)
    | `Failed (kind, message, range) ->
        ( result "failed"
            [ "kind", `String kind ; "message", `String message ;
              "range", range ],
          mark )
  in
  inject (Js.array [| result ; mark |])

(* What `abella FILE.thm' says at the end of the file. *)
let finish mark =
  reload mark ;
  ignore (Output.drain ()) ;
  Driver.Setup.mode := `batch ;
  Driver.Setup.lexbuf := Lexing.from_string "" ;
  let ok =
    match Driver.process1 !Driver.processing_state with
    | Ok _ -> true
    | Error _ -> false
    | exception Driver.Setup.AbellaExit 0 -> true
    | exception _ -> false
  in
  let said = said () in
  Driver.Setup.mode := `interactive ;
  json (`Assoc [ "ok", `Bool ok ; "said", `List said ])

(* --- What a mark holds, for the goals, the hover and the completion --- *)

let variables (sq : Prover.sequent) : Json.t list * Json.t list =
  let free, bound = List.partition Tactics.is_uninstantiated sq.vars in
  let groups =
    List.fold_left
      (fun groups (name, term) ->
        let ty = Term.ty_to_string (Term.tc [] term) in
        match List.assoc_opt ty groups with
        | Some names ->
            List.map
              (fun (t, ns) -> if t = ty then (t, name :: names) else (t, ns))
              groups
        | None -> groups @ [ (ty, [ name ]) ])
      [] free
  in
  ( List.map
      (fun (ty, names) -> `List [ strings (List.rev names) ; `String ty ])
      groups,
    if !Prover.show_instantiations then
      List.map
        (fun (name, term) ->
          `List [ `String name ; `String (Term.term_to_string term) ])
        bound
    else [] )

(* The hypotheses as Abella lists them: those with the same abbreviation in one
   line, then the others. *)
let hypotheses (sq : Prover.sequent) : Json.t list =
  let short, long =
    List.partition (fun (h : Prover.hyp) -> h.abbrev <> None) sq.hyps
  in
  let names =
    List.sort_uniq compare
      (List.filter_map (fun (h : Prover.hyp) -> h.abbrev) short)
  in
  List.map
    (fun name ->
      `List
        [ strings
            (List.filter_map
               (fun (h : Prover.hyp) ->
                 if h.abbrev = Some name then Some h.id else None)
               short) ;
          `String name ])
    names
  @ List.map
      (fun (h : Prover.hyp) ->
        `List [ strings [ h.id ] ; `String (Metaterm.metaterm_to_string h.term) ])
      long

(* A subgoal in focus is shown as it is, one that waits normalised, as Abella
   shows them. *)
let goal ?bullet ?(focused = false) (sq : Prover.sequent) : Json.t =
  let sq = Prover.activate_sequent sq in
  let sq = if focused then sq else Prover.normalize_sequent sq in
  let variables, instances = variables sq in
  `Assoc
    [ "name", `String sq.name ;
      "bullet", (match bullet with None -> `Null | Some b -> `String b) ;
      "variables", `List variables ;
      "instances", `List instances ;
      "hypotheses", `List (hypotheses sq) ;
      "conclusion", `String (Metaterm.metaterm_to_string sq.goal) ]

(* The subgoals that wait, as many of each depth as `Set subgoals' asks for. *)
let within_budget (pending : Prover.sequent list) =
  let budgets = Hashtbl.create 7 in
  List.filter
    (fun (sq : Prover.sequent) ->
      let depth = String.count sq.name '.' in
      let left =
        match Hashtbl.find_opt budgets depth with
        | Some n -> n
        | None -> (
            match Prover.subgoal_max_at depth with
            | Some n -> n
            | None -> Prover.subgoal_max_default ())
      in
      Hashtbl.replace budgets depth (left - 1) ;
      left > 0)
    pending

(* The proof at a mark: null at the top level. *)
let goals mark =
  reload mark ;
  json
    (match !Driver.processing_state with
     | Process_top _ -> `Null
     | Process_proof { thm ; proof ; _ } ->
         let shown = within_budget proof.pending in
         let focused = Option.to_list (Option.map (goal ~focused:true) proof.focused) in
         let pending = List.map (fun sq -> goal sq) shown in
         let waiting =
           List.concat_map
             (fun (f : Prover.bullet_frame) ->
               List.map (goal ~bullet:f.bullet) f.siblings)
             proof.bullets
         in
         `Assoc
           [ "theorem", `String thm ;
             "focused", `Bool (proof.focused <> None) ;
             "goals", `List (focused @ pending @ waiting) ;
             "hidden", `Int (List.length proof.pending - List.length shown) ;
             ( "bullet",
               match (proof.focused, proof.bullets) with
               | None, f :: _ -> `String f.bullet
               | _ -> `Null ) ])

let finish_name : fin -> string = function
  | Finished -> "proved"
  | Unfinished -> "skip"
  | Axiomatic -> "axiom"

let statement name (tys, thm, fin) =
  let keyword = if fin = Axiomatic then "Axiom" else "Theorem" in
  let body = Format.asprintf "%t" (Prover.print_theorem name (tys, thm)) in
  let body = String.trim body in
  let drop = String.length "Theorem" in
  keyword ^ String.sub body drop (String.length body - drop)

let define name (def : def) =
  let clause (cl : def_clause) =
    let head = Metaterm.metaterm_to_string cl.head in
    if cl.body = Metaterm.True then head
    else head ^ " := " ^ Metaterm.metaterm_to_string cl.body
  in
  let own =
    List.filter
      (fun (cl : def_clause) -> Metaterm.def_head_name cl.head = name)
      def.clauses
  in
  Printf.sprintf "%s %s : %s by\n  %s."
    (match def.flavor with Inductive -> "Define" | CoInductive -> "CoDefine")
    name
    (match Term.Itab.find_opt name def.mutual with
     | Some ty -> Term.ty_to_string ty
     | None -> "prop")
    (String.concat ";\n  " (List.map clause own))

(* What a name stands for at a mark, as Abella writes it, or null: with [local],
   first in the subgoal the next tactic works on. *)
let describe mark name local =
  reload mark ;
  let name = text name in
  let frames = Driver.current_frames () in
  let local =
    match Driver.current_proof () with
    | Some { focused = Some sq ; _ } when Js.to_bool (Js.Unsafe.coerce local) -> (
        let sq = Prover.activate_sequent sq in
        match List.find_opt (fun (h : Prover.hyp) -> h.id = name) sq.hyps with
        | Some h ->
            Some ("hypothesis", name ^ " : " ^ Metaterm.metaterm_to_string h.term)
        | None ->
            Option.map
              (fun term ->
                ("variable", name ^ " : " ^ Term.ty_to_string (Term.tc [] term)))
              (List.assoc_opt name sq.vars))
    | _ -> None
  in
  let first options = List.find_map (fun f -> f ()) options in
  json
    (match
       first
         [ (fun () -> local) ;
           (fun () ->
             Option.map
               (fun ((_, _, fin) as lemma) ->
                 (finish_name fin, statement name lemma))
               (Frame.get_lemma frames name)) ;
           (fun () ->
             Option.map
               (fun def -> ("definition", define name def))
               (Frame.get_def frames name)) ;
           (fun () ->
             Option.map
               (fun (c : Typing.centry) ->
                 ("constant", name ^ " : " ^ Term.ty_to_string c.pty.ty))
               (Frame.get_const frames name)) ;
           (fun () ->
             Option.map
               (fun knd ->
                 ( "kind",
                   name ^ " : "
                   ^ String.lowercase_ascii (Term.knd_to_string knd) ))
               (Frame.get_kind frames name)) ]
     with
     | None -> `Null
     | Some (kind, text) ->
         `Assoc [ "kind", `String kind ; "text", `String text ])

(* The names in scope at a mark: [name, kind, detail] each. *)
let names mark =
  reload mark ;
  let frames = Driver.current_frames () in
  let entry name kind detail =
    `List [ `String name ; `String kind ; `String detail ]
  in
  let kinds, consts = Frame.sign_of_stack frames in
  let local =
    match Driver.current_proof () with
    | Some { focused = Some sq ; _ } ->
        let sq = Prover.activate_sequent sq in
        List.map
          (fun (h : Prover.hyp) ->
            entry h.id "hypothesis" (Metaterm.metaterm_to_string h.term))
          sq.hyps
        @ List.map
            (fun (name, term) ->
              entry name "variable" (Term.ty_to_string (Term.tc [] term)))
            (List.filter Tactics.is_uninstantiated sq.vars)
    | _ -> []
  in
  json
    (`List
      (local
      @ List.map
          (fun (name, (l : Frame.lemma_entry)) ->
            entry name (finish_name l.fin) (Metaterm.metaterm_to_string l.stmt))
          (Frame.all_lemmas frames)
      @ Term.Itab.fold
          (fun name (c : Typing.centry) all ->
            entry name
              (if c.how = `defined then "definition" else "constant")
              (Term.ty_to_string c.pty.ty)
            :: all)
          consts []
      @ Term.Itab.fold
          (fun name knd all ->
            entry name "kind" (String.lowercase_ascii (Term.knd_to_string knd))
            :: all)
          kinds []))

(* The names a command declares: [kind, name] each. *)
let declares command =
  let all kind ids = List.map (fun id -> `List [ `String kind ; `String id ]) ids in
  json
    (`List
      (match
         (Parser.any_command_start Lexer.token (Lexing.from_string (text command))).el
       with
      | ATopCommand (Theorem (id, _, _)) -> all "theorem" [ id ]
      | ATopCommand (Axiom (id, _, _)) -> all "axiom" [ id ]
      | ATopCommand (Define (_, ids, _)) -> all "definition" (List.map fst ids)
      | ATopCommand (Kind (ids, _)) -> all "kind" ids
      | ATopCommand (Type (ids, _)) -> all "constant" ids
      | ATopCommand (SSplit (_, ids)) -> all "theorem" ids
      | ATopCommand (Module (id, _)) -> all "module" [ id ]
      | _ -> []
      | exception _ -> []))

(* The theorems and axioms of a list of names: [name, statement, how] each. *)
let theorems mark names =
  reload mark ;
  let frames = Driver.current_frames () in
  let names =
    match Json.from_string (text names) with
    | `List names -> List.filter_map (function `String s -> Some s | _ -> None) names
    | _ -> []
  in
  json
    (`List
      (List.filter_map
         (fun name ->
           Option.map
             (fun (_, stmt, fin) ->
               strings
                 [ name ; Metaterm.metaterm_to_string stmt ; finish_name fin ])
             (Frame.get_lemma frames name))
         names))

let fn1 f = inject (Js.Unsafe.callback_with_arity 1 f)
let fn2 f = inject (Js.Unsafe.callback_with_arity 2 f)
let fn3 f = inject (Js.Unsafe.callback_with_arity 3 f)

let run_js =
  inject
    (Js.Unsafe.callback_with_arity 6 (fun mark command offset line bol ms ->
         run mark command offset line bol ms))

let () =
  let api =
    Js.Unsafe.obj
      [| ("version", inject (Js.string Version.version)) ;
         ("start", fn1 start) ; ("scan", fn1 scan) ; ("run", run_js) ;
         ("finish", fn1 finish) ; ("goals", fn1 goals) ;
         ("describe", fn3 describe) ; ("names", fn1 names) ;
         ("declares", fn1 declares) ; ("theorems", fn2 theorems) |]
  in
  Js.Unsafe.set Js.Unsafe.global "playgroundAbella" api ;
  let ready = Js.Unsafe.get Js.Unsafe.global "playgroundReady" in
  if not (Js.Unsafe.equals ready Js.undefined) then
    ignore (Js.Unsafe.fun_call ready [||])
