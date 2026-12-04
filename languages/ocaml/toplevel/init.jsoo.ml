(* The toplevel's initialisation with the js_of_ocaml of OxCaml (6.3.x),
   whose backend-neutral toplevel library has JsooTop, not Direct. *)

let initialize () = Js_of_ocaml_toplevel_common.JsooTop.initialize ()
