#!/usr/bin/env bash
# A `${…}` inside another, and the keys of associative arrays.
declare -A size=([small]=S ['very large']=XL [report]=9 [a,1]=pair [a.b]=dot)
defaults=(eth0 eth1) dirs=(/usr /opt) name=robert path=/usr/local none=
echo "${1:-${defaults[0]}}" "${none:-${#defaults[@]}}" "${none:-${name:0:3}}" "${none:-${name@U}}"
echo "${path#${dirs[0]}/}" "${path/${dirs[0]}/${dirs[1]}}" "hi ${path/local/${size[small]}}"
echo "${name/${name:0:1}/${name:1:2}}" "${none:-${name/r/"t r"}}" "${none:-"${name/r/"t r"}"}"
file=report.txt k=a i=1
echo "${size[${file%.txt}]}" "${size["${file%.txt}"]}" "${size[$(echo small)]}" "${size[$k,$i]}" "${size[$k.b]}"
echo "${size[$(echo none)]:-no such size}" "${#size[${file%.txt}]}" "${size[${file%.txt}]/9/nine}"
size[${file%.txt}]=10; echo "${size[report]}" "${size["very $(echo large)"]}"
# An array made local from the one it hides.
args=(a 'b c')
add() { local args=("${args[@]}" "$@"); printf '<%s>' "${args[@]}"; declare -a args=("${args[@]:1}"); echo " ${#args[@]}"; }
add d 'e  f'; echo "${#args[@]}"
# Backslashes and braces in an operand.
price=5USD json='{"a":1}'
echo ${price/USD/\$} ${none:-\$} "${price/USD/\$}" "${json#\{}" "${json%\}}" ${none:-a\ b}
echo "${name//o/\\}" ${name//o/\\} "${none:-a\\b}" "${path//\//\\/}"
