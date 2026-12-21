#!/usr/bin/env bash
# An associative array, a function with local variables, and arithmetic.
declare -A stock=([apples]=12 [pears]=0 [plums]=7)

describe() {
  local name=$1 count=$2
  if ((count == 0)); then
    echo "$name: sold out"
  else
    echo "$name: $count left, ${name^} for $((count * 25)) cents"
  fi
}

total=0
for fruit in $(printf '%s\n' "${!stock[@]}" | sort); do
  describe "$fruit" "${stock[$fruit]}"
  ((total += stock[$fruit]))
done
echo "In all: $total, of ${#stock[@]} kinds"
