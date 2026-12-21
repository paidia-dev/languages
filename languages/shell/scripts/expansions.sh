#!/usr/bin/env bash
p=/usr/local/lib/libfoo.so.1.2
echo "${p##*/} ${p%/*} ${p%%.*} ${p#*.} ${p/lib/LIB} ${p//lib/LIB} ${#p} ${p:5:5} ${p: -3}"
unset u; echo "${u-default} ${u:-d2} ${u:=set} $u ${u:+alt}"; (echo "${nope:?is missing}"); echo "rc $?"
echo {a,b}{1..3} {10..1..3} {a..e} pre{x,y{1,2}}post $((2**10)) $((16#ff)) $((7/2)) $((-7%3))
s='hello world'; echo "${s^} ${s^^} ${s@Q} ${s@U} ${s//[aeiou]/_}"; x=$'tab\there'; echo "$x" | cat -A
shopt -s extglob; f="foo123bar"; echo "${f//+([0-9])/-} ${f/#foo/X} ${f/%bar/Y}"
[[ "2026-12-21" =~ ^([0-9]{4})-([0-9]{2})-([0-9]{2})$ ]] && echo "${BASH_REMATCH[@]}"
printf '%s|%5.2f|%05d|%x|%b|%(%Y)T\n' str 3.14159 42 255 'a\tb' 0
