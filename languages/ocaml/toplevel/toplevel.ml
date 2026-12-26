(* OCaml's toplevel as a script for a Web Worker. It speaks no protocol: it
   puts one object on the worker's global scope, `playgroundOcaml`, and the
   worker's glue (toplevel.ts) speaks JSON-RPC and calls it.

     playgroundOcaml.run(code, tests, onPhrase, options) -> { verdicts }
     playgroundOcaml.forget(session)
     playgroundOcaml.written() -> { stdout, stderr }
     playgroundOcaml.language   (the package's id, if it is not "ocaml")

   [code] runs, and [tests] (or null) after it, for the checks. [options] is
   { session?: string, structure: boolean, firstLine: number,
     given: function, onStart: function, exited: function, stopped: function }: the session whose environment the run shares (without
   one, it starts from a fresh environment); whether each part runs as the
   structures of a compiled file, not phrase by phrase (Session.run); how many
   lines of [code] come before the reader's, so that the compiler's line
   numbers count from the reader's first line; a function that begins the run's
   standard input and gives its arguments, `Sys.argv` whole, called once
   what the run before left unread is dropped; and a function called as each
   phrase (or, in the tests, each check) begins, with
   { part, line, column, endLine, endColumn } or { part: "check", name }.
   [exited] is a function whose result is the status of the first `exit` since
   its last call, or undefined; [stopped] says whether there was one, and does
   not count as such a call.
   [onPhrase] is called as each phrase ends, with an object

     { part, line, column, endLine, endColumn, printed, stdout, stderr, ok,
       exited?, diagnostics: [{ kind, message, line?, column?, endLine?, endColumn? }] }

   [part] is "code" or "tests"; lines count from 1, columns from 0 in
   bytes of UTF-8, as the compiler does. [verdicts] is null without [tests],
   else [{ name, passed, detail, expected, got }], the last two for a
   comparison. [forget] drops the environment of a session,
   or of every one if [session] is undefined. [written] takes what the phrase
   that runs has written so far, which its report then leaves out.

   The same file is compiled by js_of_ocaml and by wasm_of_ocaml, each with
   its own library that compiles phrases at run time (the dune files). It
   calls [playgroundReady] when it is up, if the glue defined one. *)

open Js_of_ocaml

(* Effect is linked whatever the document uses, so that it can always
   perform one. *)
let _ = Effect.perform

(* What a phrase writes, kept for its answer. *)
let out = Buffer.create 256
let err = Buffer.create 256

(* Whether the program has called `exit`. It gets an exception for it, and what
   it prints when it handles that one is no output of its own. *)
let stopped = ref (fun () -> false)
let keep b s = if not (!stopped ()) then Buffer.add_string b s

(* Not what is in Format's boxes: a flush would close them. *)
let written () =
  flush stdout;
  flush stderr;
  let take b =
    let s = Buffer.contents b in
    Buffer.clear b;
    s
  in
  let o = take out in
  (o, take err)

let output () =
  Format.pp_print_flush Format.std_formatter ();
  Format.pp_print_flush Format.err_formatter ();
  written ()

let str s = Js.Unsafe.inject (Js.string s)
let num (n : int) = Js.Unsafe.inject n
let bool b = Js.Unsafe.inject (Js.bool b)
let arr l = Js.Unsafe.inject (Js.array (Array.of_list l))
let obj fields = Js.Unsafe.obj (Array.of_list fields)

let place (p : Session.place) =
  [
    ("line", num p.line);
    ("column", num p.column);
    ("endLine", num p.end_line);
    ("endColumn", num p.end_column);
  ]

let diagnostic (d : Session.diagnostic) =
  let kind =
    match d.kind with
    | Error -> "error"
    | Warning -> "warning"
    | Alert -> "alert"
  in
  obj
    (("kind", str kind)
    :: ("message", str d.message)
    :: Option.fold ~none:[] ~some:place d.place)

let part_name : Program.part -> string = function
  | Code -> "code"
  | Tests -> "tests"

let phrase (part : Program.part) (p : Session.phrase) =
  obj
    ([
       ("part", str (part_name part));
       ("printed", str p.printed);
       ("stdout", str p.stdout);
       ("stderr", str p.stderr);
       ("diagnostics", arr (List.map diagnostic p.diagnostics));
       ("ok", bool p.ok);
     ]
    @ Option.fold ~none:[] ~some:(fun status -> [ ("exited", num status) ]) p.exited
    @ place p.place)

let verdict (v : Check.verdict) =
  obj
    ([
       ("name", str v.name); ("passed", bool v.passed); ("detail", str v.detail);
     ]
    @
    match v.values with
    | Some (expected, got) -> [ ("expected", str expected); ("got", str got) ]
    | None -> [])

let text s = Js.to_string s
let optional s = Option.map text (Js.Optdef.to_option s)

(* Drops what a run left in the buffer of `stdin`: the page gives nothing until [given] is called.
   `Scanf.Scanning.stdin` has a buffer, an end and counts of its own, and no function that begins it
   again: it takes all that a new one on `stdin` has, but for the last field, its name. *)
let drain () =
  let buffer = Bytes.create 4096 in
  (try while input stdin buffer 0 4096 > 0 do () done
   with Sys_error _ -> (* The program closed it. *) ());
  let scanned = Obj.repr Scanf.Scanning.stdin
  and fresh = Obj.repr (Scanf.Scanning.from_channel stdin) in
  for i = 0 to Obj.size scanned - 2 do
    Obj.set_field scanned i (Obj.field fresh i)
  done

let run code tests (on_phrase : Js.Unsafe.any) options =
  let session = optional (Js.Unsafe.get options "session") in
  let structure = Js.to_bool (Js.Unsafe.get options "structure") in
  let first_line =
    int_of_float (Js.float_of_number (Js.Unsafe.get options "firstLine"))
  in
  let started = Js.Unsafe.get options "onStart" in
  let on_start fields =
    if Js.typeof started = Js.string "function" then
      ignore (Js.Unsafe.fun_call started [| Js.Unsafe.inject (obj fields) |])
  in
  let exited () =
    Option.map
      (fun status -> int_of_float (Js.float_of_number status))
      (Js.Optdef.to_option
         (Js.Unsafe.fun_call (Js.Unsafe.get options "exited") [||]))
  in
  stopped := (fun () -> Js.to_bool (Js.Unsafe.fun_call (Js.Unsafe.get options "stopped") [||]));
  drain ();
  let given = Js.Unsafe.fun_call (Js.Unsafe.get options "given") [||] in
  Toploop.override_sys_argv (Array.map text (Js.to_array given));
  Check.on_start :=
    (fun name -> on_start [ ("part", str "check"); ("name", str name) ]);
  let verdicts =
    Program.run ~session ~structure ~first_line ~output ~exited
      ~on_start:(fun part p ->
        on_start (("part", str (part_name part)) :: place p))
      ~on_phrase:(fun part p ->
        ignore
          (Js.Unsafe.fun_call on_phrase [| Js.Unsafe.inject (phrase part p) |]))
      ~code:(text code)
      ~tests:(Option.map text (Js.Opt.to_option tests))
  in
  obj
    [
      ( "verdicts",
        Option.fold ~none:(Js.Unsafe.inject Js.null)
          ~some:(fun vs -> arr (List.map verdict vs))
          verdicts );
    ]

(* The language of the answers, when the package is not the plain "ocaml"
   (modules/languages/ocaml.nix writes its id here). *)
let language = "" (* @language@ *)

let () =
  Js_of_ocaml_toplevel_common.Direct.initialize ();
  Sys.interactive := false;
  Session.start ();
  (* Eta-expanded: OxCaml reads a partial application as local, and a
     flusher must be global. *)
  Sys_js.set_channel_flusher stdout (fun s -> keep out s);
  Sys_js.set_channel_flusher stderr (fun s -> keep err s);
  Js.Unsafe.set Js.Unsafe.global "playgroundOcaml"
    (obj
       (("run", Js.Unsafe.inject (Js.wrap_callback run))
       :: ( "forget",
            Js.Unsafe.inject
              (Js.wrap_callback (fun session ->
                   Session.forget (optional session))) )
       :: ( "written",
            Js.Unsafe.inject
              (Js.wrap_callback (fun () ->
                   let stdout, stderr = written () in
                   obj [ ("stdout", str stdout); ("stderr", str stderr) ])) )
       :: (if language = "" then [] else [ ("language", str language) ])));
  let ready = Js.Unsafe.get Js.Unsafe.global "playgroundReady" in
  if Js.typeof ready = Js.string "function" then
    ignore (Js.Unsafe.fun_call ready [||])
