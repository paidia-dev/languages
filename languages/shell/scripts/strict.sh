#!/usr/bin/env bash
set -euo pipefail
trap 'echo "cleaning up $?"' EXIT
echo "data" > source.txt
cp source.txt copy.txt
sum() { local n=0 x; for x; do ((n += x)) || true; done; echo "$n"; }
sum 1 2 3
cp missing.txt other.txt
echo "never printed"
