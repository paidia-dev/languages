(* What the language server (lsp.ml) takes from the Merlin it is built with,
   here OCaml's: the server's name, Merlin's version, and, as OCaml has no
   modes, none for hover. The OxCaml package replaces this file. *)

open Merlin_kernel

let server_name = "ocaml-playground-merlin"
let merlin_version = Merlin_config.version

let modes (_ : Mpipeline.t) (_ : int) : (Ocaml_parsing.Location.t * string) list
    =
  []
