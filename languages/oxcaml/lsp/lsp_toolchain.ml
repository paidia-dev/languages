(* What the language server (../../ocaml/lsp/lsp.ml) takes from the Merlin it
   is built with, here OxCaml's, which replaces the OCaml package's file of the
   same name: its version, which its build leaves unsubstituted in
   Merlin_config ("%VERSION%"), is written in by the Nix build, and hover
   shows the modes Merlin infers. Its question where a name is bound has one
   part more than OCaml's. *)

open Merlin_kernel

let server_name = "oxcaml-playground-merlin"
let merlin_version = "@merlin_version@"

(* The modes of the expressions around a position ("@ local once ..."),
   innermost first, each with its location. *)
let modes pipeline offset =
  Query_commands.dispatch pipeline
    (Query_protocol.Mode_enclosing
       { position = `Offset offset; override_verbosity = None })

let locate pipeline offset =
  Query_commands.dispatch pipeline
    (Query_protocol.Locate (None, `ML, `Offset offset, None))
