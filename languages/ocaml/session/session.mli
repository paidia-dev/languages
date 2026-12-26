(** The toplevel, with an environment for each session: code run phrase by
    phrase, each answered with what the toplevel prints, the program's output,
    and errors and warnings with their places. *)

type kind = Error | Warning | Alert

type place = { line : int; column : int; end_line : int; end_column : int }
(** Lines from 1, columns from 0, in bytes of UTF-8, as the compiler counts
    them; the end is exclusive. With a [first_line] (see {!run}), the lines
    before the code are 0 and below. *)

type diagnostic = { kind : kind; place : place option; message : string }
(** [place] is [None] where the compiler gives none. [message] is the
    compiler's, without its place: ["Error: Unbound value x"]. *)

type phrase = {
  place : place;
  printed : string;
      (** What the toplevel answers: ["val x : int = 42\n"], or
          ["Exception: Failure \"x\".\n"]. *)
  stdout : string;  (** What the phrase wrote to stdout. *)
  stderr : string;  (** And to stderr. *)
  diagnostics : diagnostic list;
  ok : bool;  (** It compiled, and ran without an exception. *)
  exited : int option;  (** The status, if the program ended itself here. *)
}

val start : unit -> unit
(** Call once, after the toplevel is initialised: takes over the printing of
    errors and warnings, and remembers the environment that {!within} begins
    with. *)

val within : string option -> (unit -> 'a) -> 'a
(** [within session f] is [f ()], whose {!run}s share an environment: the
    definitions, the printers, the settings that directives change, and the
    directory the program is in. It is
    the one that [f] of the last [within] of the same [session] left. The first
    begins with the one {!start} saw, as does every [within None], whose
    environment is dropped at the end. Weak type variables are named from
    ['_weak1] in each: the toplevel's own counter never goes back. *)

val forget : string option -> unit
(** Drops the environment of a session, or with [None] of every one. *)

val run :
  print:bool ->
  structure:bool ->
  first_line:int ->
  ends:bool ->
  output:(unit -> string * string) ->
  exited:(unit -> int option) ->
  on_start:(place -> unit) ->
  on_phrase:(phrase -> unit) ->
  string ->
  unit
(** [run ~print ~structure ~first_line ~ends ~output ~exited ~on_start
     ~on_phrase code], in {!within}, parses [code] and runs it, calling [on_start] with a phrase's
    place before it runs and [on_phrase] after it. The compiler's own line
    numbers (in an [Assert_failure], and in places) count from the line after
    [first_line] lines of [code]: the reader's code follows hidden code of that
    many lines, and its first line is line 1. [print] says whether the toplevel
    prints values and types. [output ()] returns the stdout and the stderr
    written since its last call. A syntax error ends the run, after the phrases
    before it.

    [exited ()] is the status of the first [exit] since its last call. The
    phrase that called it ends there, as does one with [#quit], and with [ends]
    the run does. A run that reaches its end calls what the program gave
    [at_exit]; if that prints or fails, it is a phrase of its own, at the place
    of the last one.

    A phrase is one structure item: each definition has its own answer, an
    error stops only its item, and the modes of an item are settled before
    the next is typed.

    With [structure], a phrase is what a compiler types at once: the
    definitions up to each toplevel directive, or up to the end, however
    [;;] separates them. OxCaml infers modes across such a structure (a
    function's [local] parameter may follow from a use further down), so a
    program runs when it compiles. An error anywhere stops the whole
    structure, and its answer (the toplevel's [val] lines, the output) is
    one, for its span. An expression that ends the structure runs after it,
    as a phrase of its own so that its value prints, if the rest ran. *)
