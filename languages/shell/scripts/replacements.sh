#!/usr/bin/env bash
# Backslashes, quotes, `${b}` and `&` in `${v//a/b}`, quoted and not.
p=a/b/c q=a.b.c s='say "hi"' w='a\b' it="it's"
echo "${p//\//\\}" ${p//\//\\}
echo "${q//./\\.}" ${q//./\\.}
echo "${s//\"/\\\"}"
echo "${w//\\//}" "${w//\\/\\\\}" "${w//[\\]/-}" "${w#*\\}" "${w%\\*}"
echo "'${it//\'/\'\\\'\'}'"
printf 'aXb\na.b\n' | grep "^${q%.c}$"
x=a.b; printf 'aXb\na.b\n' | grep "^${x//./\\.}$"
lines=$'l1\nl2'; echo "${lines//$'\n'/\\n}"
sep=:: ext=.c; echo "${p//\//${sep}}" "${q/%${ext}/.d${sep%:}}" "${q/${none:-a.b}/x}" ${q/a/${sep}}
back='\'; echo "${p//\//$back}" "${p//\//"$back"}"
echo "$(echo "${q//./\\.}")" "${none:-a\\b}" "a\\b"
cat <<END
${q//./\\.}
END
# An unquoted `&` is the text matched.
t=cat mark='<&>'
echo "${t/a/<&>}" "${t/a/<\&>}" "${t/a/"<&>"}" "${t/a/$mark}" "${t/a/"$mark"}" "${t//[act]/&&}"
echo "${t/#c/[&]}" "${t/%t/[&]}" "${t/#/&-}" "${t/a/\\&}"
shopt -u patsub_replacement
echo "${t/a/<&>}" "${t/a/$mark}"
