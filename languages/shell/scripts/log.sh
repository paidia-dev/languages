#!/bin/bash
cat > access.log <<'EOF'
10.0.0.1 - - [01/Jan/2026:10:00:01 +0000] "GET / HTTP/1.1" 200 512
10.0.0.2 - - [01/Jan/2026:10:00:02 +0000] "GET /a HTTP/1.1" 404 12
10.0.0.1 - - [01/Jan/2026:10:01:03 +0000] "POST /b HTTP/1.1" 500 99
10.0.0.3 - - [01/Jan/2026:11:00:01 +0000] "GET / HTTP/1.1" 200 1024
EOF
awk '{ s[$9]++; b[$1]+=$10 } END { for (k in s) print "status", k, s[k]; for (i in b) printf "%s\t%d\n", i, b[i] }' access.log | sort
grep -oE '"(GET|POST) [^ ]+' access.log | sed -E 's/^"([A-Z]+) (.*)/\2 \1/' | sort | uniq -c
awk -F'[:[]' '{h[$3]++} END{PROCINFO["sorted_in"]="@ind_str_asc"; for(k in h) print k, h[k]}' access.log
