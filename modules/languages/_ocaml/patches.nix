# The patches of js_of_ocaml and wasm_of_ocaml, both of the one source of the two compilers, in the
# order they are applied (compilers.nix). The LGPL asks that a package says how its runtime was
# changed: `<id>.SOURCE.txt' of OCaml and OxCaml ends with these (ocaml.nix, oxcaml.nix).
#   js_of_ocaml-stack-depth.patch  a recursion without end is `Stack_overflow'. `--effects=cps'
#       keeps the stack on the heap, where such a recursion took all of the memory and ended the
#       worker. Each call that is no tail call now knows its depth, and four million is the most.
#   js_of_ocaml-page.patch         wasm_of_ocaml's loader fetches its module also where a page
#       stands in for Node.js, which is how a program gets its files (languages/ocaml/files.ts).
[
  ./js_of_ocaml-stack-depth.patch
  ./js_of_ocaml-page.patch
]
