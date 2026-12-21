#!/usr/bin/env bash
set -o pipefail
false | true; echo "$? ${PIPESTATUS[*]}"; yes | head -n 2; echo "${PIPESTATUS[@]}"
set -e; (set -e; false; echo no) || echo "sub failed"; f() { false; echo reached; }; f || true
if ! out=$(ls /nope 2>&1); then echo "err: ${out##*: }"; fi
set -u; (echo "$undefined") 2>&1 | sed 's/.*: //'; echo end; x=$(false); echo never
