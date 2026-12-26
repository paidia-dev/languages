#!/usr/bin/env bash
# Compiles the WebAssembly toplevel (./dune):
#   compile.sh WASM_OF_OCAML EXPORT.txt TOPLEVEL.bc LOADER.js -I DIRECTORY...
# wasm_of_ocaml writes the loader and, beside it, LOADER.assets/code-<hash>.wasm.
# Whole-program, the program is one module; two would need a worker that
# fetches both, so two fail the build.
# The flags at the end say where the interfaces of the units in EXPORT.txt are.
set -euo pipefail
compiler=$1 export=$2 program=$3 loader=$4
"$compiler" compile --toplevel --effects=cps --export="$export" \
  "${@:5}" "$program" -o "$loader"
shopt -s nullglob
modules=("${loader%.js}".assets/*.wasm)
if [ ${#modules[@]} -ne 1 ]; then
  echo "compile.sh: wasm_of_ocaml wrote ${#modules[@]} modules, not one" >&2
  exit 1
fi
