#!/usr/bin/env bash
exec 3> three.txt; echo to3 >&3; exec 3>&-; cat three.txt
{ echo out; echo err >&2; } 2>&1 >/dev/null | sed 's/^/E:/'
{ echo out; echo err >&2; } > both.txt 2>&1; wc -l < both.txt; ls nonexist 2>/dev/null || echo "rc $?"
diff <(printf '1\n2\n3\n') <(printf '1\n3\n4\n'); echo "diff $?"
exec 4<>rw.txt; echo abc >&4; exec 4<&-; cat rw.txt >> both.txt; tail -n1 both.txt
while IFS= read -r -u5 l; do echo "[$l]"; done 5< <(printf 'a  b\nc\\d\n'); set -o noclobber; echo x > both.txt; echo "rc $?"; echo x >| both.txt; cat both.txt
cat <<-EOF | tee copy.txt | wc -c
	indented $(( 1 + 1 ))
	EOF
coproc C { while read -r x; do echo "co:$x"; done; }; echo hi >&"${C[1]}"; read -r y <&"${C[0]}"; echo "$y"; kill $C_PID
