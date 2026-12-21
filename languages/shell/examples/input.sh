#!/usr/bin/env bash
# Standard input and the arguments are the fields below the code (`inputs`).
if (($# == 0)); then
  echo "Arguments: none"
else
  printf 'Argument: %s\n' "$@"
fi

lines=0
while read -r line; do
  lines=$((lines + 1))
  echo "$lines: ${line^^}"
done
echo "Lines read: $lines"
