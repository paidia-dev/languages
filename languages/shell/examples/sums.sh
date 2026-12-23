#!/usr/bin/env bash
# sales.csv is a file beside the code: the script finds it in its directory.
tail -n +2 sales.csv |
  awk -F, '{ sold[$1] += $2 } END { for (town in sold) printf "%-6s %d\n", town, sold[town] }' |
  sort

echo "Best day: $(tail -n +2 sales.csv | sort -t, -k2,2nr | head -n 1)"
