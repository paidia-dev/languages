#!/usr/bin/env bash
# The directories of what a document can use, one -I flag for the backends' compilers a pair of lines:
#   includes.sh OCAMLFIND LIBRARIES.txt
set -euo pipefail
mapfile -t extra <"$2"
"$1" query -recursive -format '%d' compiler-libs.toplevel qcheck-core "${extra[@]}" | sort -u |
  while read -r directory; do printf -- '-I\n%s\n' "$directory"; done
