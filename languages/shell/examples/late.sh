#!/usr/bin/env bash
# Which bus is late the most? late.csv is a file beside the script.
tail -n +2 late.csv |
  awk -F, '
    { sum[$1] += $3; count[$1]++ }
    END { for (bus in sum) printf "%s %.1f\n", bus, sum[bus] / count[bus] }' |
  sort -k2,2nr |
  while read -r bus late; do
    printf 'Bus %-3s %4s min ' "$bus" "$late"
    printf '%*s\n' "${late%.*}" '' | tr ' ' '#'
  done

IFS=, read -r bus stop minutes < <(sort -t, -k3,3nr late.csv | head -n 1)
echo "The worst: bus $bus at the $stop, $minutes minutes."
