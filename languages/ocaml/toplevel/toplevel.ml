(* OCaml's toplevel as a script for a Web Worker. It speaks no protocol: it
   puts one object on the worker's global scope, `playgroundOcaml`, and the
   worker's glue (toplevel.ts) speaks JSON-RPC and calls it.

     playgroundOcaml.run(setup, code, tests, onPhrase, options) -> { verdicts }
     playgroundOcaml.language   (the package's id, if it is not "ocaml")

   [setup] runs first, then [code]; [tests] (or null) runs after, for the
   checks. Each starts from a fresh environment. [options] is
   { structure: boolean, firstLine: number, onStart: function }: whether each
   part runs as the structures of a compiled file, not phrase by phrase
   (Session.run); how many lines of [code] come before the reader's, so that
   the compiler's line numbers count from the reader's first line; and a
   function called as each phrase (or, in the tests, each check) begins, with
   { part, line, column, endLine, endColumn } or { part: "check", name }.
   [onPhrase] is called as each phrase ends, with an object

     { part, line, column, endLine, endColumn, printed, stdout, stderr, cut, ok,
       diagnostics: [{ kind, message, line?, column?, endLine?, endColumn? }] }

   [part] is "setup", "code" or "tests"; lines count from 1, columns from 0 in
   bytes of UTF-8, as the compiler does. [verdicts] is null without [tests],
   else [{ name, passed, detail }].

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

let output () =
  Format.pp_print_flush Format.std_formatter ();
  Format.pp_print_flush Format.err_formatter ();
  flush stdout;
  flush stderr;
  let take b =
    let s = Buffer.contents b in
    Buffer.clear b;
    s
  in
  let o = take out in
  (o, take err)

(* A phrase that prints without end is stopped by the host, which restarts
   the worker; one that prints much and ends is cut here. *)
let limit = 20_000

let cut s =
  if String.length s <= limit then (s, false)
  else
    (* Not inside a UTF-8 sequence: back up to the byte that starts it. *)
    let n = ref limit in
    while !n > 0 && Char.code s.[!n] land 0xC0 = 0x80 do
      decr n
    done;
    (String.sub s 0 !n, true)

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
  | Setup -> "setup"
  | Code -> "code"
  | Tests -> "tests"

let phrase (part : Program.part) (p : Session.phrase) =
  let printed, printed_cut = cut p.printed
  and stdout, stdout_cut = cut p.stdout
  and stderr, stderr_cut = cut p.stderr in
  obj
    ([
       ("part", str (part_name part));
       ("printed", str printed);
       ("stdout", str stdout);
       ("stderr", str stderr);
       ("cut", bool (printed_cut || stdout_cut || stderr_cut));
       ("diagnostics", arr (List.map diagnostic p.diagnostics));
       ("ok", bool p.ok);
     ]
    @ place p.place)

let verdict (v : Check.verdict) =
  obj
    [
      ("name", str v.name); ("passed", bool v.passed); ("detail", str v.detail);
    ]

let run setup code tests (on_phrase : Js.Unsafe.any) options =
  let text s = Js.to_string s in
  let structure = Js.to_bool (Js.Unsafe.get options "structure") in
  let first_line =
    int_of_float (Js.float_of_number (Js.Unsafe.get options "firstLine"))
  in
  let started = Js.Unsafe.get options "onStart" in
  let on_start fields =
    if Js.typeof started = Js.string "function" then
      ignore (Js.Unsafe.fun_call started [| Js.Unsafe.inject (obj fields) |])
  in
  Check.on_start :=
    (fun name -> on_start [ ("part", str "check"); ("name", str name) ]);
  let verdicts =
    Program.run ~structure ~first_line ~output
      ~on_start:(fun part p ->
        on_start (("part", str (part_name part)) :: place p))
      ~on_phrase:(fun part p ->
        ignore
          (Js.Unsafe.fun_call on_phrase [| Js.Unsafe.inject (phrase part p) |]))
      ~setup:(text setup) ~code:(text code)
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
  (* Init is init.common.ml or init.jsoo.ml, by the js_of_ocaml in use
     (dune). *)
  Init.initialize ();
  Sys.interactive := false;
  Session.start ();
  (* Eta-expanded: OxCaml reads a partial application as local, and a
     flusher must be global. *)
  Sys_js.set_channel_flusher stdout (fun s -> Buffer.add_string out s);
  Sys_js.set_channel_flusher stderr (fun s -> Buffer.add_string err s);
  Js.Unsafe.set Js.Unsafe.global "playgroundOcaml"
    (obj
       (("run", Js.Unsafe.inject (Js.wrap_callback run))
       :: (if language = "" then [] else [ ("language", str language) ])));
  let ready = Js.Unsafe.get Js.Unsafe.global "playgroundReady" in
  if Js.typeof ready = Js.string "function" then
    ignore (Js.Unsafe.fun_call ready [||])
