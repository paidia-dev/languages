(** The checks of an exercise. Its [test.ml] calls these after the reader's
    code, one check per phrase; each records a verdict, which the cell shows and
    the runner asserts. A gap still [failwith "not implemented"] fails its
    checks with "not implemented yet". *)

type verdict = {
  name : string;
  passed : bool;
  detail : string;
  values : (string * string) option;
}
(** Why a check failed: [detail] in words, or [values], what was expected and
    what came, as [print] writes them. *)

val equal :
  ?print:('a -> string) ->
  ?eq:('a -> 'a -> bool) ->
  string ->
  expected:'a ->
  (unit -> 'a) ->
  unit
(** [equal name ~expected f] passes when [f ()] equals [expected], by [eq]
    (structural equality by default). [print] shows both values when it fails.
*)

val holds : string -> (unit -> bool) -> unit
(** [holds name f] passes when [f ()] is [true]. *)

val property :
  ?count:int -> string -> 'a QCheck.arbitrary -> ('a -> bool) -> unit
(** [property name arb law] passes when [law] holds for [count] values (100 by
    default) drawn from [arb], from a fixed seed, so that a reader and the
    checks see the same verdict. A failure names the smallest counterexample
    QCheck found, if [arb] can print. *)

val on_start : (string -> unit) ref
(** Called with a check's name as it begins, so that the host can time each
    check on its own. Does nothing until set. *)

val exited : (unit -> int option) ref
(** The status, if the function of a check that raised had called [exit]: where
    the host makes [exit] an exception, that is why the check failed. [None]
    until set. *)

val reset : unit -> unit
(** Forget the verdicts so far. *)

val verdicts : unit -> verdict list
(** The verdicts since the last {!reset}, in order. *)
