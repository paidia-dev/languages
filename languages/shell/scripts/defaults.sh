#!/usr/bin/env bash
# The quoted text of a default is text, not a pattern, and a `${…}` in arithmetic is read whole.
greet() { local name=${1:-"World! (all of it)"} sep=${2:-', '}; printf 'Hello%s%s\n' "$sep" "$name"; }
greet; greet Ann ' - '
none=; usage="${none:-"usage: main.sh [-h] (file|dir)?"}"; echo "$usage"
: "${pattern:="*.txt"}"; echo "$pattern"
case x.txt in $pattern) echo match ;; esac
case 'a*' in "${none:-"a*"}") echo literal ;; esac
case ab in "${none:-"a*"}") echo no ;; ${none:-a*}) echo pattern ;; esac
[[ ab == ${none:-"a*"} ]] || echo quoted
version=1.2.3 time=05:30 parts=(4 5)
echo $(( ${version//./} + 1 )) $(( ${time%:*} * 60 + ${time#*:} )) $(( ${version:0:1} + ${#parts[@]} ))
echo $(( ${parts[${version:0:1}]} * 2 )) $(( ${none:-7} + ${version##*.} ))
