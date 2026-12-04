#!/usr/bin/env bash
# Compiles the language server (./dune) and packs the interfaces it types
# against (pack.ts) into OUT_DIR/cmis-N.bin, which the worker's loader puts
# into the pseudo file system under /static/cmis (../lsp.ts):
#   embed.sh JS_OF_OCAML OCAMLFIND OCAML_WHERE CHECK_OBJS LIBRARIES.txt LSP.BC STUBS.JS OUT.JS OUT_DIR
# The standard library's, QCheck's, Check's and the libraries' (one findlib
# name a line in LIBRARIES.txt) with everything those need. Each unit's .cmi
# and .cmti (which carries the doc comments hover shows); its .cmt only for a
# unit without a .cmti. The standard library's camlinternal* have no .cmti
# worth shipping. A pack holds at most 16 MiB (a host may refuse a file over
# 25 MiB: the framework's docs/protocol.md §1); embedded in the script the files would take
# 2.5 times their size.
set -euo pipefail
jsoo=$1 findlib=$2 where=$3 check=$4 libraries=$5 bytecode=$6 stubs=$7 out=$8 packs=$9
mapfile -t extra <"$libraries"
files=()
add() { files+=("$1"); }
for f in "$where"/*.cmi "$where"/stdlib*.cmti; do add "$f"; done
for f in "$check"/check.cmi "$check"/check.cmti; do add "$f"; done
# Local dune libraries (OxCaml's `sources'): their object directories, in EMBED_LOCAL.
for dir in ${EMBED_LOCAL:-}; do
  for f in "$dir"/*.cmi "$dir"/*.cmti; do
    if [ -e "$f" ]; then add "$f"; fi
  done
  for f in "$dir"/*.cmt; do
    if [ -e "$f" ] && [ ! -e "${f}i" ]; then add "$f"; fi
  done
done
mapfile -t dirs < <("$findlib" query -recursive -format '%d' qcheck-core "${extra[@]}" | sort -u)
for dir in "${dirs[@]}"; do
  # The standard library's own subdirectories (unix, str, ...) hold theirs.
  for f in "$dir"/*.cmi "$dir"/*.cmti; do
    if [ -e "$f" ]; then add "$f"; fi
  done
  for f in "$dir"/*.cmt; do
    if [ -e "$f" ] && [ ! -e "${f}i" ]; then add "$f"; fi
  done
done
node "$(dirname "$0")/pack.ts" "$packs" $((16 * 1024 * 1024)) "${files[@]}"
exec "$jsoo" --opt 3 --no-sourcemap --target-env=browser "$stubs" "$bytecode" -o "$out"
