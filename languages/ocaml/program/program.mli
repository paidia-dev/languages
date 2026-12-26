(** One run, in the environment of its session or in a fresh one: the document,
    and, for a check, the tests that run after it, whose verdicts it returns. *)

type part = Code | Tests

val run :
  session:string option ->
  structure:bool ->
  first_line:int ->
  output:(unit -> string * string) ->
  exited:(unit -> int option) ->
  on_start:(part -> Session.place -> unit) ->
  on_phrase:(part -> Session.phrase -> unit) ->
  code:string ->
  tests:string option ->
  Check.verdict list option
(** [session] is {!Session.within}'s. The document is printed as a toplevel
    would; the tests are not. [structure] and [first_line] are {!Session.run}'s
    ([first_line] is for the document alone: the tests count from their own
    first line), and so is [exited]. An [exit] ends the document, not the tests:
    each of their phrases runs, and one that exits is a failed check. [on_start] is told where each
    phrase is before it runs. A test phrase that fails outside a check (it does
    not compile against the document, say) adds a failed verdict of its own, so
    that no failure goes unseen. [None] without tests. *)

val problem : Session.phrase -> string option
(** What went wrong in a phrase, in one line, if anything did: its exit
    status, else its first error, else its exception, else its first warning. *)
