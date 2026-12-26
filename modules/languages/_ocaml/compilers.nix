# js_of_ocaml and wasm_of_ocaml as the toplevels need them, OCaml's and OxCaml's: an overlay of the
# scope that holds them, for nixpkgs' `ocamlPackages' and for opam-nix's. patches.nix says what
# each patch does.
_: prev:
let
  patched =
    package:
    package.overrideAttrs (old: {
      patches = (old.patches or [ ]) ++ import ./patches.nix;
    });
in
{
  js_of_ocaml-compiler = patched prev.js_of_ocaml-compiler;
  wasm_of_ocaml-compiler = patched prev.wasm_of_ocaml-compiler;
}
