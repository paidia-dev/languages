#!/usr/bin/env bash
# Arrays made from arrays: quoted, one element for each; unquoted, split into words.
p() { printf '%d:' "$#"; printf ' <%s>' "$@"; echo; }
declare -A size=([apple]=3); files=("my notes.txt" "c.txt" d.txt)
keys=("${!size[@]}" "${!files[@]}"); p "${keys[@]}"
b=("${files[@]%.txt}"); p "${b[@]}"
b=("${files[@]/t/T}"); p "${b[@]}"
b=("${files[@]^^}"); p "${b[@]}"
b+=("${files[@]#my }"); p "${b[@]}"
b=("${files[@]}" "${files[@]:1}" "x${files[@]}y" "${files[*]}"); p "${b[@]}"
f() {
  local -a names=("${@##*/}") rest=("${@:2}")
  p "${names[@]}"
  p "${rest[@]}"
}
f "dir/a b" dir/c d
set -- "1 2" 3 4
words="a b c d" name=words
b=(${files[@]:0:2}); p "${b[@]}"
b=(${@:2} ${@:1:1}); p "${b[@]}"
b=(${!files[@]}); p "${b[@]}"
b=(${words:0:3}); p "${b[@]}"
b=(${!name}); p "${b[@]}"
b=(${files[@]/my/our own}); p "${b[@]}"
empty=(); b=("${empty[@]}" "${empty[@]+"${empty[@]}"}"); p "${#b[@]}"
IFS=,; list=1,,2; b=(${list:0:3} "${files[@]:0:2}"); p "${b[@]}"
