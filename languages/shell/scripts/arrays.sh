#!/usr/bin/env bash
declare -A price=([apple]=3 [pear]=5 ["dragon fruit"]=12)
declare -a order=(pear apple "dragon fruit")
total=0
for k in "${order[@]}"; do printf '%-12s %3d\n' "$k" "${price[$k]}"; ((total += price[$k])); done
echo "total $total of ${#price[@]}"
a=(one two three four); echo "${a[@]:1:2}" "${a[-1]}" "${!a[@]}" "${a[@]/o/0}" "${a[@]^^}"
unset 'a[1]'; declare -p a; a+=(five); echo "${#a[@]} ${a[*]}"
mapfile -t lines < <(printf 'l%d\n' {1..5}); echo "${#lines[@]} ${lines[3]}"
IFS=, read -ra f <<< "x,y,,z"; declare -p f
declare -n ref=a; ref+=(six); echo "${a[-1]}"; printf -v out '%q ' "${order[@]}"; echo "$out"
