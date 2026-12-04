#!/usr/bin/env bash
# Compiles the WebAssembly toplevel (./dune):
#   compile.sh WASM_OF_OCAML EXPORT.txt CHECK.cmi TOPLEVEL.bc LOADER.js
# wasm_of_ocaml writes the loader and, beside it, LOADER.assets/code-<hash>.wasm.
# Whole-program, the program is one module; two would need a worker that
# fetches both, so two fail the build.
# Check is the toplevel's own library, whose interface wasm_of_ocaml does not
# find alone (findlib knows only the installed ones): -I its objects.
set -euo pipefail
compiler=$1 export=$2 check=$3 program=$4 loader=$5
"$compiler" compile --toplevel --effects=cps --export="$export" \
  -I "$(dirname "$check")" "$program" -o "$loader"
shopt -s nullglob
modules=("${loader%.js}".assets/*.wasm)
if [ ${#modules[@]} -ne 1 ]; then
  echo "compile.sh: wasm_of_ocaml wrote ${#modules[@]} modules, not one" >&2
  exit 1
fi
