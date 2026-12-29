(* The OCaml package's language server: Merlin (merlin-lib, the library
   ocaml-lsp-server is built on) compiled by js_of_ocaml into the script of a
   dedicated Web Worker. It knows the environment the toplevel starts in:
   the standard library, QCheck, Check and the libraries the package was
   built with, whose .cmi, .cmti and .cmt files are embedded in the script,
   in js_of_ocaml's pseudo file system under /static/cmis (dune builds the
   list: embed.sh).

   The protocol is LSP's without its Content-Length framing: each postMessage
   carries one JSON-RPC 2.0 message as a JSON string, in both directions
   (docs/protocol.md §3.1). What differs between the Merlins this file is
   compiled against (OCaml's, and OxCaml's for the OxCaml package) is in
   lsp_toolchain.ml: the server's name, Merlin's version, and the modes hover
   shows, which only OxCaml has. It does:

   - initialize, initialized, shutdown, exit;
   - textDocument/didOpen, didChange (full sync; a change with a range is
     applied too) and didClose, for any number of documents;
   - textDocument/publishDiagnostics after each open and change, once the
     document has been still for [debounce_ms] (at once after an open):
     Merlin's lexer, parser and type errors and the compiler's warnings;
   - textDocument/hover: the type of the identifier or expression under the
     position, in an OCaml code block (with its modes on a line below, in
     OxCaml), and its doc comment if it has one;
   - textDocument/definition: where the document binds the name under the
     position;
   - textDocument/references: the places in the document of what that name
     means, also of a library's;
   - textDocument/prepareRename and rename: another name for what the document
     binds, unless the program would then mean something else;
   - textDocument/codeAction: a match on a value with a case for each of its
     constructors, or the cases that a match lacks;
   - textDocument/signatureHelp: the type of the function whose next argument
     is being written, and which one that is;
   - textDocument/inlayHint: the type of each top-level [let] binding's value
     after its name;
   - textDocument/completion: the values, constructors, fields, modules,
     module types and types in scope that start with the identifier before
     the cursor, after [Module.] those of the module, each with its kind and
     its type as [detail].

   A document is a script for the toplevel. Merlin reads it as an
   implementation, which accepts the same phrases with [;;] or without; a
   line starting with [#] and a letter (a directive, [#show List]) is
   blanked first, since an implementation has none. Positions are LSP's,
   with UTF-16 columns, converted to the byte offsets Merlin counts in.
   Analysis is synchronous: a request waits for the diagnostics running
   before it, and Merlin keeps its typing state between runs, so a change
   retypes only what follows it. The context files of a run (a prelude, a
   setup) are not part of a document, but a page's setup and prelude are: the
   host puts them at the start of the document (docs/plan.md D49), so what
   they define is bound here. *)

open Js_of_ocaml
open Merlin_utils
open Merlin_kernel
open Ocaml_parsing
module Format_doc = Ocaml_utils.Format_doc

let cmi_dir = "/static/cmis"
let debounce_ms = 150

let config =
  let c = Mconfig.initial in
  {
    c with
    ocaml =
      {
        c.ocaml with
        warnings =
          (let open Ocaml_utils in
           Warnings.restore c.ocaml.warnings;
           (* OxCaml's, which is not true here (../session/session.ml). *)
           Warnings.parse_alert_option "-unsafe_effects";
           Warnings.backup ());
      };
    merlin =
      {
        c.merlin with
        stdlib = Some cmi_dir;
        build_path = [ cmi_dir ];
        cmt_path = [ cmi_dir ];
      };
    query = { c.query with filename = "playground.ml"; directory = cmi_dir };
  }

(* The document. *)

let uri = ref ""
let text = ref ""
let version = ref 0

(* Every open document's text and version; [select] makes one the document
   the functions below work on. *)
let documents : (string, string * int) Hashtbl.t = Hashtbl.create 8

(* Each line's first byte, for converting offsets to positions. *)
let line_starts = ref [| 0 |]

let set_text s =
  text := s;
  let starts = ref [ 0 ] in
  String.iteri (fun i c -> if c = '\n' then starts := (i + 1) :: !starts) s;
  line_starts := Array.of_list (List.rev !starts)

let select u =
  match Hashtbl.find_opt documents u with
  | Some (t, v) ->
      uri := u;
      version := v;
      set_text t;
      true
  | None -> false

let store () = Hashtbl.replace documents !uri (!text, !version)

(* The number of bytes of the UTF-8 sequence that starts with [c], and of
   UTF-16 code units of the character it encodes. *)
let utf8_width c =
  let c = Char.code c in
  if c < 0x80 then (1, 1)
  else if c < 0xe0 then (2, 1)
  else if c < 0xf0 then (3, 1)
  else (4, 2)

(* The UTF-16 code units of [s] from one byte offset to another. *)
let units s from upto =
  let rec go i acc =
    if i >= upto then acc
    else
      let bytes, w = utf8_width s.[i] in
      go (i + bytes) (acc + w)
  in
  go from 0

(* The byte offset of an LSP position (line, UTF-16 column), clamped to its
   line. *)
let offset_of_position line character =
  let s = !text and starts = !line_starts in
  let n = String.length s in
  if line < 0 then 0
  else if line >= Array.length starts then n
  else
    let rec go i units =
      if i >= n || s.[i] = '\n' || units >= character then i
      else
        let bytes, w = utf8_width s.[i] in
        go (min n (i + bytes)) (units + w)
    in
    go starts.(line) 0

(* The LSP position (line, UTF-16 column) of a byte offset. *)
let position_of_offset offset =
  let s = !text and starts = !line_starts in
  let offset = max 0 (min offset (String.length s)) in
  let rec find lo hi =
    (* the last line starting at or before [offset], in [lo, hi] *)
    if lo >= hi then lo
    else
      let mid = (lo + hi + 1) / 2 in
      if starts.(mid) <= offset then find mid hi else find lo (mid - 1)
  in
  let line = find 0 (Array.length starts - 1) in
  (line, units s starts.(line) offset)

(* What Merlin reads: the document with each directive line blanked, byte
   for byte, so that offsets stay the same. *)
let merlin_text () =
  let b = Bytes.of_string !text in
  Array.iter
    (fun start ->
      let n = Bytes.length b in
      if
        start + 1 < n
        && Bytes.get b start = '#'
        && match Bytes.get b (start + 1) with
           | 'a' .. 'z' | 'A' .. 'Z' -> true
           | _ -> false
      then
        let stop =
          match Bytes.index_from_opt b start '\n' with Some i -> i | None -> n
        in
        Bytes.fill b start (stop - start) ' ')
    !line_starts;
  Bytes.unsafe_to_string b

let with_pipeline f =
  let pipeline = Mpipeline.make config (Msource.make (merlin_text ())) in
  Mpipeline.with_pipeline pipeline (fun () -> f pipeline)

(* JSON, as JavaScript values. *)

type json = Js.Unsafe.any

let obj fields : json = Js.Unsafe.inject (Js.Unsafe.obj (Array.of_list fields))
let str s : json = Js.Unsafe.inject (Js.string s)
let int i : json = Js.Unsafe.inject i
let bool b : json = Js.Unsafe.inject (Js.bool b)
let arr l : json = Js.Unsafe.inject (Js.array (Array.of_list l))
let null : json = Js.Unsafe.inject Js.null

let send (message : json) =
  let message =
    Js.Unsafe.set message "jsonrpc" (Js.string "2.0");
    message
  in
  Worker.post_message ((Js.Unsafe.meth_call Js._JSON "stringify" [| message |] : Js.js_string Js.t))

let field (v : json) name : json option =
  if Js.Opt.test (Js.Opt.return v) && Js.typeof v = Js.string "object" then
    let f : json = Js.Unsafe.get v (Js.string name) in
    if Js.Optdef.test (Js.Optdef.return f) && Js.Opt.test (Js.Opt.return f)
    then Some f
    else None
  else None

let ( / ) v name = Option.bind v (fun v -> field v name)
(* A JSON value as what it is: the caller checked its shape, or the client
   sent what LSP says. *)
let cast (v : json) : 'a = Obj.magic v

let to_string : json option -> string option =
  Option.map (fun v -> Js.to_string (cast v))
let to_int : json option -> int option =
  Option.map (fun v -> int_of_float (Js.float_of_number (cast v)))

let position_json (line, character) =
  obj [ ("line", int line); ("character", int character) ]

let range_json start stop =
  obj
    [
      ("start", position_json (position_of_offset start));
      ("end", position_json (position_of_offset stop));
    ]

let loc_range (loc : Location.t) =
  let offset (p : Lexing.position) = p.pos_cnum in
  let start = offset loc.loc_start and stop = offset loc.loc_end in
  range_json start (max start stop)

let position_offset position =
  match (to_int (position / "line"), to_int (position / "character")) with
  | Some line, Some character -> Some (offset_of_position line character)
  | _ -> None

(* The offset of a request's [params.position]. *)
let request_offset params =
  Option.value ~default:0 (position_offset (params / "position"))

(* The offsets that a range is between, if there is one. *)
let range_offsets range =
  match (position_offset (range / "start"), position_offset (range / "end")) with
  | Some start, Some stop -> Some (start, stop)
  | _ -> None

(* Diagnostics. *)

let print_doc doc = Format.asprintf "@[%a@]" Format_doc.Doc.format doc

(* Merlin reports a warning or an alert as an error from the source
   [Warning] whose text the compiler printed: "Warning 26 [unused-var]:
   unused variable x." or "Alert deprecated: ...", "Error (warning ...)"
   if it is an error. The warning's number is the diagnostic's code. *)
let warning_code message =
  let prefix = "Warning " in
  let n = String.length prefix in
  if String.length message > n && String.sub message 0 n = prefix then
    let rec digits i =
      if i < String.length message && message.[i] >= '0' && message.[i] <= '9'
      then digits (i + 1)
      else i
    in
    let stop = digits n in
    if stop > n then Some (String.sub message n (stop - n)) else None
  else None

(* What an error says of another place. The page shows the name and the line of
   an interface of the library, and leads to a place in the document. *)
let other_place file line range words =
  let uri, range =
    if Filename.basename file = config.query.filename then (!uri, range ())
    else
      let start = position_json (line - 1, 0) in
      ( "playground://outside/" ^ Filename.basename file,
        obj [ ("start", start); ("end", start) ] )
  in
  obj
    [
      ("location", obj [ ("uri", str uri); ("range", range) ]);
      ("message", str words);
    ]

(* The lines of a message, without those that only name a place and what is
   there, on that line or the next one:

     File "playground.ml", line 2, characters 2-13: Expected declaration *)
let rec told = function
  | [] -> ([], [])
  | line :: rest -> (
      let place file line start stop words =
        let from = offset_of_position (line - 1) 0 in
        let range () = range_json (from + start) (from + stop) in
        (other_place file line range, words)
      in
      let format : _ format4 = "File %S, line %d, characters %d-%d: %s@\n" in
      match (Scanf.sscanf_opt line format place, rest) with
      | Some (place, ""), words :: rest ->
          let lines, places = told rest in
          (lines, place (String.trim words) :: places)
      | Some (place, words), rest ->
          let lines, places = told rest in
          (lines, place words :: places)
      | None, rest ->
          let lines, places = told rest in
          (line :: lines, places))

(* A sub-message of an error. One may be a place without a text: OxCaml's error
   for a [once] value used twice ends "... has already been used at:". *)
let sub_message (sub : Location.msg) =
  match String.trim (print_doc sub.txt) with
  | "" when not sub.loc.loc_ghost && sub.loc <> Location.none ->
      let start = sub.loc.loc_start in
      let range () = loc_range sub.loc in
      ([], [ other_place start.pos_fname start.pos_lnum range "here" ])
  | text -> ([ text ], [])

let diagnostic (error : Location.error) =
  let lines, places =
    told (String.split_on_char '\n' (print_doc error.main.txt))
  in
  let more, others = List.split (List.map sub_message error.sub) in
  let message = String.trim (String.concat "\n" (List.concat (lines :: more))) in
  let severity, code =
    match (error.kind, error.source) with
    | (Report_error | Report_warning_as_error _ | Report_alert_as_error _), Warning
      ->
        let is_error =
          String.length message >= 5 && String.sub message 0 5 = "Error"
        in
        ((if is_error then 1 else 2), warning_code message)
    | Report_error, _ -> (1, None)
    | Report_warning_as_error w, _ | Report_alert_as_error w, _ -> (1, Some w)
    | Report_warning w, _ | Report_alert w, _ -> (2, Some w)
  in
  obj
    ([
       ("range", loc_range error.main.loc);
       ("severity", int severity);
       ("source", str "ocaml");
       ("message", str message);
       ("relatedInformation", arr (List.concat (places :: others)));
     ]
    @ match code with Some c -> [ ("code", str c) ] | None -> [])

let errors () =
  with_pipeline (fun pipeline ->
      Query_commands.dispatch pipeline
        (Query_protocol.Errors { lexing = true; parsing = true; typing = true }))

let publish_diagnostics () =
  let diagnostics =
    try List.map diagnostic (errors ())
    with exn ->
      [
        obj
          [
            ("range", range_json 0 0);
            ("severity", int 1);
            ("source", str "ocaml");
            ( "message",
              str ("The analysis failed: " ^ Printexc.to_string exn) );
          ];
      ]
  in
  send
    (obj
       [
         ("method", str "textDocument/publishDiagnostics");
         ( "params",
           obj
             [
               ("uri", str !uri);
               ("version", int !version);
               ("diagnostics", arr diagnostics);
             ] );
       ])

let timers : (string, json) Hashtbl.t = Hashtbl.create 8

let clear_timeout t =
  let global = Js.Unsafe.global in
  ignore (Js.Unsafe.fun_call (Js.Unsafe.get global "clearTimeout") [| t |])

let schedule_diagnostics delay =
  let global = Js.Unsafe.global in
  let u = !uri in
  Option.iter clear_timeout (Hashtbl.find_opt timers u);
  Hashtbl.replace timers u
    (Js.Unsafe.fun_call (Js.Unsafe.get global "setTimeout")
       [|
         Js.Unsafe.inject
           (Js.wrap_callback (fun () ->
                Hashtbl.remove timers u;
                if select u then publish_diagnostics ()));
         int delay;
       |])

(* Hover. *)

let is_space c = c = ' ' || c = '\t' || c = '\n' || c = '\r'

(* A doc comment's odoc markup, made Markdown: code blocks [{[ ... ]}],
   code [[...]], references [{!M.x}], bold and italic. The rest stays. *)
let markdown_of_odoc s =
  let b = Buffer.create (String.length s) in
  let n = String.length s in
  let rec text i =
    if i >= n then ()
    else if i + 1 < n && s.[i] = '{' && s.[i + 1] = '[' then (
      let stop =
        let rec find j =
          if j + 1 >= n then n
          else if s.[j] = ']' && s.[j + 1] = '}' then j
          else find (j + 1)
        in
        find (i + 2)
      in
      Buffer.add_string b "\n```ocaml\n";
      Buffer.add_string b (String.trim (String.sub s (i + 2) (stop - i - 2)));
      Buffer.add_string b "\n```\n";
      text (stop + 2))
    else if s.[i] = '[' then code (i + 1) (i + 1) 1
    else if i + 1 < n && s.[i] = '{' && (s.[i + 1] = '!' || s.[i + 1] = 'b' || s.[i + 1] = 'i') then
      markup i
    else (
      Buffer.add_char b s.[i];
      text (i + 1))
  and code start j depth =
    if j >= n then (
      Buffer.add_char b '[';
      text start)
    else if s.[j] = '[' then code start (j + 1) (depth + 1)
    else if s.[j] = ']' && depth = 1 then (
      Buffer.add_char b '`';
      Buffer.add_string b (String.sub s start (j - start));
      Buffer.add_char b '`';
      text (j + 1))
    else if s.[j] = ']' then code start (j + 1) (depth - 1)
    else code start (j + 1) depth
  and markup i =
    match String.index_from_opt s i '}' with
    | None ->
        Buffer.add_char b '{';
        text (i + 1)
    | Some stop -> (
        let inner = String.sub s (i + 1) (stop - i - 1) in
        match inner.[0] with
        | '!' ->
            let target = String.sub inner 1 (String.length inner - 1) in
            let target =
              match String.index_opt target ':' with
              | Some k -> String.sub target (k + 1) (String.length target - k - 1)
              | None -> target
            in
            Buffer.add_string b ("`" ^ target ^ "`");
            text (stop + 1)
        | ('b' | 'i') as style
          when String.length inner > 1 && is_space inner.[1] ->
            let mark = if style = 'b' then "**" else "_" in
            Buffer.add_string b mark;
            Buffer.add_string b (String.trim (String.sub inner 1 (String.length inner - 1)));
            Buffer.add_string b mark;
            text (stop + 1)
        | _ ->
            Buffer.add_char b '{';
            text (i + 1))
  in
  text 0;
  Buffer.contents b

(* A doc comment without the indentation its lines after the first share,
   which Markdown would take for a code block. *)
let dedent doc =
  match String.split_on_char '\n' doc with
  | [] | [ _ ] -> doc
  | first :: rest ->
      let indent line =
        let n = String.length line in
        let rec go i = if i < n && (line.[i] = ' ' || line.[i] = '\t') then go (i + 1) else i in
        let i = go 0 in
        if i = n then None else Some i
      in
      let common =
        List.fold_left
          (fun acc line ->
            match indent line with Some i -> min acc i | None -> acc)
          max_int rest
      in
      let strip line =
        if String.length line >= common && common < max_int then
          String.sub line common (String.length line - common)
        else String.trim line
      in
      String.concat "\n" (first :: List.map strip rest)

let is_ident_char c =
  match c with
  | 'a' .. 'z' | 'A' .. 'Z' | '0' .. '9' | '_' | '\'' | '.' -> true
  | c -> Char.code c >= 0x80

let hover offset =
  let s = !text in
  let n = String.length s in
  let on_text =
    (offset < n && not (is_space s.[offset]))
    || (offset > 0 && offset <= n && is_ident_char s.[offset - 1])
  in
  if not on_text then null
  else
    with_pipeline (fun pipeline ->
        match
          Query_commands.dispatch pipeline
            (Query_protocol.Type_enclosing (None, `Offset offset, Some 0))
        with
        | (loc, `String typ, _) :: _ ->
            let doc =
              match
                Query_commands.dispatch pipeline
                  (Query_protocol.Document (None, `Offset offset))
              with
              | `Found doc -> Some (markdown_of_odoc (dedent (String.trim doc)))
              | _ -> None
              | exception _ -> None
            in
            (* The modes of that same expression, if the toolchain has
               them: "@ local once ...", on a line of its own. *)
            let modes =
              match
                List.find_opt
                  (fun ((l : Location.t), _) ->
                    l.loc_start.pos_cnum = loc.loc_start.pos_cnum
                    && l.loc_end.pos_cnum = loc.loc_end.pos_cnum)
                  (Lsp_toolchain.modes pipeline offset)
              with
              | Some (_, m) when m <> "" -> "\n" ^ m
              | _ -> ""
              | exception _ -> ""
            in
            let value =
              "```ocaml\n" ^ typ ^ modes ^ "\n```"
              ^ match doc with Some d when d <> "" -> "\n\n---\n\n" ^ d | _ -> ""
            in
            obj
              [
                ("contents", obj [ ("kind", str "markdown"); ("value", str value) ]);
                ("range", loc_range loc);
              ]
        | _ -> null)

(* Names in the document: where one is bound, its other places, and a new
   name for it. The package holds no sources of the libraries, so it does not
   say where their names are bound. *)

let in_name i =
  i >= 0
  && i < String.length !text
  && is_ident_char !text.[i]
  && !text.[i] <> '.'

let rec name_start i = if in_name (i - 1) then name_start (i - 1) else i
let rec name_stop i = if in_name i then name_stop (i + 1) else i

(* The offset at which the document binds the name at [offset]. *)
let bound_at offset =
  with_pipeline (fun pipeline ->
      match Lsp_toolchain.locate pipeline offset with
      | `Found (file, (pos : Lexing.position))
        when Option.fold ~none:true
               ~some:(fun f -> Filename.basename f = config.query.filename)
               file ->
          Some pos.pos_cnum
      | `At_origin -> Some (name_start offset)
      | _ -> None)

let location start stop =
  obj [ ("uri", str !uri); ("range", range_json start stop) ]

let definition offset =
  match bound_at offset with
  | Some start -> location start (max (start + 1) (name_stop start))
  | None -> null

(* Where the document has what the name at [offset] means, in order: from where
   to where, without the modules before it ([x] of [M.x]). *)
let places offset =
  let place ({ loc; _ } : Query_protocol.occurrence) =
    let first = loc.loc_start.pos_cnum and stop = loc.loc_end.pos_cnum in
    let start = max first (name_start stop) in
    let start = if start = stop then first (* an operator *) else start in
    (start, stop)
  in
  let found, _ =
    with_pipeline (fun pipeline ->
        Query_commands.dispatch pipeline
          (Query_protocol.Occurrences (`Ident_at (`Offset offset), `Buffer)))
  in
  List.sort_uniq compare (List.map place found)

let references offset with_declaration =
  let left_out = if with_declaration then None else bound_at offset in
  places offset
  |> List.filter (fun (start, _) -> Some start <> left_out)
  |> List.map (fun (start, stop) -> location start stop)

(* Where the fields are declared, and where those end that a record has
   without a value: [{ x }]. *)
let fields_and_puns () =
  let declared = ref [] and ends = ref [] in
  let fields l =
    List.iter
      (fun ((label : Longident.t Location.loc), _) ->
        if label.loc.loc_ghost then
          ends := label.loc.loc_end.pos_cnum :: !ends)
      l
  in
  let default = Ast_iterator.default_iterator in
  let expr it (e : Parsetree.expression) =
    (match e.pexp_desc with Pexp_record (l, _) -> fields l | _ -> ());
    default.expr it e
  and pat it (p : Parsetree.pattern) =
    (match p.ppat_desc with Ppat_record (l, _) -> fields l | _ -> ());
    default.pat it p
  in
  let label_declaration it (l : Parsetree.label_declaration) =
    declared := l.pld_name.loc.loc_start.pos_cnum :: !declared;
    default.label_declaration it l
  in
  let it = { default with expr; pat; label_declaration } in
  with_pipeline (fun pipeline ->
      match Mpipeline.reader_parsetree pipeline with
      | `Implementation structure -> it.structure it structure
      | `Interface _ -> ());
  (!declared, !ends)

(* The edits that give the name at [offset] another one, each a place, the
   text before the new name and the text after it. Where one name stands for
   two, as in [{ x }] and [f ~x], the other one stays. *)
let renaming offset =
  let s = !text and found = places offset in
  let fields, puns = fields_and_puns () in
  let is_field = List.exists (fun (start, _) -> List.mem start fields) found in
  let edit (start, stop) =
    let was = String.sub s start (stop - start) in
    let labelled i = i > 0 && (s.[i - 1] = '~' || s.[i - 1] = '?') in
    if List.mem stop puns then
      if is_field then (start, stop, "", " = " ^ was)
      else (start, stop, was ^ " = ", "")
    else if labelled start then (start, stop, was ^ ":", "")
    else if start > 0 && s.[start - 1] = '(' && labelled (start - 1) then
      (start - 1, stop, was ^ ":(", "")
    else (start, stop, "", "")
  in
  List.map edit found

(* Whether the program means the same after a renaming: it has no more errors
   than before, and the new name as many places as the old one had. *)
let means_the_same edits name =
  let mistakes () =
    errors ()
    |> List.filter (fun (e : Location.error) -> e.source <> Warning)
    |> List.length
  in
  let before = mistakes () and s = !text in
  let b = Buffer.create (String.length s) in
  let from =
    List.fold_left
      (fun from (start, stop, left, right) ->
        Buffer.add_substring b s from (start - from);
        List.iter (fun part -> Buffer.add_string b part) [ left; name; right ];
        stop)
      0 edits
  in
  Buffer.add_substring b s from (String.length s - from);
  set_text (Buffer.contents b);
  Fun.protect ~finally:(fun () -> set_text s) @@ fun () ->
  match edits with
  | [] -> false
  | (start, _, left, _) :: _ -> (
      try
        List.compare_lengths (places (start + String.length left)) edits = 0
        && mistakes () <= before
      with _ -> (* Merlin finds no place of a name such as [né]. *) false)

let edit_json start stop new_text =
  obj [ ("range", range_json start stop); ("newText", str new_text) ]

let workspace_edit edits = obj [ ("changes", obj [ (!uri, arr edits) ]) ]

let rename offset name =
  let is_name = String.for_all (fun c -> is_ident_char c && c <> '.') name in
  let edits = if bound_at offset = None then [] else renaming offset in
  if name <> "" && is_name && means_the_same edits name then
    let edit (start, stop, left, right) =
      edit_json start stop (left ^ name ^ right)
    in
    workspace_edit (List.map edit edits)
  else null

let prepare_rename offset =
  let start = name_start offset and stop = name_stop offset in
  if start < stop && bound_at offset <> None then range_json start stop
  else null

(* Signature help: a function's type, and the parameter that the next argument
   is for. Merlin's places in the type are bytes, LSP's UTF-16 units. *)
let signature_help offset =
  let query : Query_protocol.signature_help =
    {
      position = `Offset offset;
      trigger_kind = None;
      is_retrigger = false;
      active_signature_help = None;
    }
  in
  match
    with_pipeline (fun pipeline ->
        Query_commands.dispatch pipeline (Query_protocol.Signature_help query))
  with
  | None -> null
  | Some { label; parameters; active_param; _ } ->
      let parameter (p : Query_protocol.signature_help_param) =
        let place = List.map (units label 0) [ p.label_start; p.label_end ] in
        obj [ ("label", arr (List.map int place)) ]
      in
      let signature =
        obj
          [
            ("label", str label);
            ("parameters", arr (List.map parameter parameters));
          ]
      in
      obj
        [
          ("signatures", arr [ signature ]);
          ("activeSignature", int 0);
          ("activeParameter", int active_param);
        ]

(* What Merlin offers for a value or a pattern: a match with a case for each
   constructor, or the cases that a match lacks, [_] where the reader writes. *)
let code_actions (start, stop) =
  match
    with_pipeline (fun pipeline ->
        Query_commands.dispatch pipeline
          (Query_protocol.Case_analysis (`Offset start, `Offset stop)))
  with
  | exception _ -> (* No value with cases. *) []
  | loc, cases ->
      let edit = edit_json loc.loc_start.pos_cnum loc.loc_end.pos_cnum cases in
      [
        obj
          [
            ("title", str "Case analysis");
            ("kind", str "refactor.rewrite");
            ("edit", workspace_edit [ edit ]);
          ];
      ]

(* Completion. *)

let completion_kind (entry : Query_protocol.Compl.entry) =
  (* LSP's CompletionItemKind *)
  match entry.kind with
  | `Value ->
      let rec arrow i =
        i + 1 < String.length entry.desc
        && ((entry.desc.[i] = '-' && entry.desc.[i + 1] = '>') || arrow (i + 1))
      in
      if arrow 0 then 3 (* Function *) else 6 (* Variable *)
  | `Constructor -> 4
  | `Variant -> 20 (* EnumMember *)
  | `Label -> 5 (* Field *)
  | `Module -> 9
  | `Modtype -> 8 (* Interface *)
  | `Type -> 22 (* Struct *)
  | `MethodCall -> 2
  | `Keyword -> 14

let completion offset =
  let s = !text in
  let offset = min offset (String.length s) in
  let rec back i = if i > 0 && is_ident_char s.[i - 1] then back (i - 1) else i in
  let start = back offset in
  let prefix = String.sub s start (offset - start) in
  let word_start =
    match String.rindex_opt prefix '.' with
    | Some k -> start + k + 1
    | None -> start
  in
  if prefix = "" then obj [ ("isIncomplete", bool true); ("items", arr []) ]
  else
    let { Query_protocol.Compl.entries; _ } =
      with_pipeline (fun pipeline ->
          Query_commands.dispatch pipeline
            (Query_protocol.Complete_prefix (prefix, `Offset offset, [], false, true)))
    in
    let range = range_json word_start offset in
    let items =
      List.mapi
        (fun i (entry : Query_protocol.Compl.entry) ->
          obj
            ([
               ("label", str entry.name);
               ("kind", int (completion_kind entry));
               ("sortText", str (Printf.sprintf "%04d" i));
               ( "textEdit",
                 obj [ ("range", range); ("newText", str entry.name) ] );
             ]
            @ (if entry.desc <> "" then [ ("detail", str entry.desc) ] else [])
            @ if entry.deprecated then [ ("tags", arr [ int 1 ]) ] else []))
        entries
    in
    obj [ ("isIncomplete", bool false); ("items", arr items) ]

(* Inlay hints: the type of each top-level [let] binding's value, after its
   name (": int list"). Merlin's own [Inlay_hints] query reaches only the
   bindings inside expressions, so this asks [Type_enclosing] at each name of
   the structure's [let]s, a binding with a type annotation or a pattern that
   is no plain name excepted. *)

let one_line s =
  String.split_on_char '\n' s
  |> List.map String.trim
  |> List.filter (( <> ) "")
  |> String.concat " "

let inlay_hints () =
  with_pipeline (fun pipeline ->
      match Mpipeline.reader_parsetree pipeline with
      | `Interface _ -> []
      | `Implementation structure ->
          List.concat_map
            (fun (item : Parsetree.structure_item) ->
              match item.pstr_desc with
              | Pstr_value (_, bindings) ->
                  List.filter_map
                    (fun (vb : Parsetree.value_binding) ->
                      match (vb.pvb_pat.ppat_desc, vb.pvb_constraint) with
                      | Ppat_var name, None when not name.loc.loc_ghost -> (
                          match
                            Query_commands.dispatch pipeline
                              (Query_protocol.Type_enclosing
                                 (None, `Offset name.loc.loc_start.pos_cnum, Some 0))
                          with
                          | (_, `String typ, _) :: _ ->
                              Some (name.loc.loc_end.pos_cnum, ": " ^ one_line typ)
                          | _ -> None
                          | exception _ -> None)
                      | _ -> None)
                    bindings
              | _ -> [])
            structure)

(* The hints inside the request's range, if it has one. *)
let inlay_hints_in params =
  let from, upto =
    Option.value ~default:(0, String.length !text) (range_offsets (params / "range"))
  in
  arr
    (List.filter_map
       (fun (offset, label) ->
         if offset < from || offset > upto then None
         else
           Some
             (obj
                [
                  ("position", position_json (position_of_offset offset));
                  ("label", str label);
                  ("kind", int 1 (* Type *));
                ]))
       (inlay_hints ()))

(* Messages. *)

let capabilities =
  obj
    [
      ("positionEncoding", str "utf-16");
      ( "textDocumentSync",
        obj [ ("openClose", bool true); ("change", int 1) ] );
      ("hoverProvider", bool true);
      ("definitionProvider", bool true);
      ("referencesProvider", bool true);
      ("codeActionProvider", bool true);
      ("renameProvider", obj [ ("prepareProvider", bool true) ]);
      ( "signatureHelpProvider",
        obj [ ("triggerCharacters", arr [ str " "; str "~"; str "(" ]) ] );
      ("inlayHintProvider", bool true);
      ( "completionProvider",
        obj
          [
            ("triggerCharacters", arr [ str "." ]);
            ("resolveProvider", bool false);
          ] );
    ]

let server_info =
  obj
    [
      ("name", str Lsp_toolchain.server_name);
      ( "version",
        str
          (Printf.sprintf "Merlin %s, OCaml %s, js_of_ocaml %s"
             Lsp_toolchain.merlin_version Sys.ocaml_version
             Sys_js.js_of_ocaml_version) );
    ]

let apply_change (change : json) =
  let new_text = Option.value ~default:"" (to_string (Some change / "text")) in
  match range_offsets (Some change / "range") with
  | Some (a, b) ->
      let s = !text in
      set_text
        (String.sub s 0 a ^ new_text ^ String.sub s b (String.length s - b))
  | None -> set_text new_text

let respond id result = send (obj [ ("id", id); ("result", result) ])

let respond_error id code message =
  send
    (obj
       [
         ("id", id);
         ("error", obj [ ("code", int code); ("message", str message) ]);
       ])

(* Selects the document a request or notification names; false if none is
   open. *)
let select_request params =
  match to_string (params / "textDocument" / "uri") with
  | Some u -> select u
  | None -> false

let handle (message : json) =
  let id = field message "id" in
  let params = field message "params" in
  match (to_string (Some message / "method"), id) with
  | Some "initialize", Some id ->
      respond id
        (obj [ ("capabilities", capabilities); ("serverInfo", server_info) ])
  | Some "shutdown", Some id -> respond id null
  | Some "textDocument/hover", Some id ->
      respond id
        (if select_request params then hover (request_offset params) else null)
  | Some "textDocument/definition", Some id ->
      respond id
        (if select_request params then definition (request_offset params) else null)
  | Some "textDocument/references", Some id ->
      let declaration =
        match params / "context" / "includeDeclaration" with
        | Some v -> Js.to_bool (cast v)
        | None -> true
      in
      respond id
        (if select_request params then
           arr (references (request_offset params) declaration)
         else null)
  | Some "textDocument/prepareRename", Some id ->
      respond id
        (if select_request params then prepare_rename (request_offset params)
         else null)
  | Some "textDocument/rename", Some id ->
      let name = Option.value ~default:"" (to_string (params / "newName")) in
      respond id
        (if select_request params then rename (request_offset params) name
         else null)
  | Some "textDocument/codeAction", Some id ->
      let range = if select_request params then range_offsets (params / "range") else None in
      respond id (arr (Option.fold ~none:[] ~some:code_actions range))
  | Some "textDocument/signatureHelp", Some id ->
      respond id
        (if select_request params then signature_help (request_offset params)
         else null)
  | Some "textDocument/completion", Some id ->
      respond id
        (if select_request params then completion (request_offset params)
         else obj [ ("isIncomplete", bool false); ("items", arr []) ])
  | Some "textDocument/inlayHint", Some id ->
      respond id
        (if select_request params then inlay_hints_in params else arr [])
  | Some meth, Some id ->
      respond_error id (-32601) (Printf.sprintf "Unsupported method %s." meth)
  | Some "textDocument/didOpen", None ->
      let document = params / "textDocument" in
      Option.iter
        (fun u ->
          uri := u;
          version := Option.value ~default:0 (to_int (document / "version"));
          set_text (Option.value ~default:"" (to_string (document / "text")));
          store ();
          schedule_diagnostics 0)
        (to_string (document / "uri"))
  | Some "textDocument/didChange", None ->
      if select_request params then begin
        Option.iter
          (fun v -> version := v)
          (to_int (params / "textDocument" / "version"));
        (match params / "contentChanges" with
        | Some changes ->
            Array.iter apply_change (Js.to_array (cast changes))
        | None -> ());
        store ();
        schedule_diagnostics debounce_ms
      end
  | Some "textDocument/didClose", None ->
      Option.iter
        (fun u ->
          Option.iter clear_timeout (Hashtbl.find_opt timers u);
          Hashtbl.remove timers u;
          Hashtbl.remove documents u;
          send
            (obj
               [
                 ("method", str "textDocument/publishDiagnostics");
                 ( "params",
                   obj [ ("uri", str u); ("diagnostics", arr []) ] );
               ]))
        (to_string (params / "textDocument" / "uri"))
  | Some "exit", None ->
      let close : json = Js.Unsafe.get Js.Unsafe.global "close" in
      if Js.typeof close = Js.string "function" then
        ignore (Js.Unsafe.fun_call close [||])
  | _ -> (* initialized, $/cancelRequest, $/setTrace, ... *) ()

let () =
  Worker.set_onmessage (fun (data : json) ->
      match
        if Js.typeof data = Js.string "string" then
          Js.Unsafe.meth_call Js._JSON "parse" [| data |]
        else data
      with
      | exception _ -> respond_error null (-32700) "The message is not JSON."
      | message -> (
          try handle message
          with exn -> (
            match field message "id" with
            | Some id ->
                respond_error id (-32603)
                  ("The analysis failed: " ^ Printexc.to_string exn)
            | None -> ())))
