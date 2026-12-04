(* The toplevel's initialisation with js_of_ocaml 6.5.0 and later: the
   backend-neutral toplevel, which each backend's dynlink library, linked
   beside it, compiles the phrases for. *)

let initialize () = Js_of_ocaml_toplevel_common.Direct.initialize ()
