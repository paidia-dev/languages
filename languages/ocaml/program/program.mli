(** One run, in the environment of its session or in a fresh one: the context
    that runs first (a package's prelude and setup files), the document, and,
    for a check, the tests that run after it, whose verdicts it returns. *)

type part = Setup | Code | Tests

val run :
  session:string option ->
  structure:bool ->
  first_line:int ->
  output:(unit -> string * string) ->
  on_start:(part -> Session.place -> unit) ->
  on_phrase:(part -> Session.phrase -> unit) ->
  setup:string ->
  code:string ->
  tests:string option ->
  Check.verdict list option
(** [session] is {!Session.within}'s. The document is printed as a toplevel
    would; the setup and the tests are not. [structure] and [first_line] are
    {!Session.run}'s ([first_line] is for the document alone: the setup and the
    tests count from their own first lines). [on_start] is told where each
    phrase is before it runs. A test phrase that fails outside a check (it does
    not compile against the document, say) adds a failed verdict of its own, so
    that no failure goes unseen. [None] without tests. *)

val problem : Session.phrase -> string option
(** What went wrong in a phrase, in one line, if anything did: its first
    error, else its exception, else its first warning. *)
