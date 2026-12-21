# The most frequent words of a text: each tool does one thing, a pipe joins them.
text='The quick brown fox jumps over the lazy dog.
The dog sleeps, the fox runs; the end.'

printf '%s\n' "$text" |
  tr '[:upper:]' '[:lower:]' |
  grep -oE '[a-z]+' |
  sort |
  uniq -c |
  sort -k1,1nr -k2 |
  head -n 4 |
  awk '{ printf "%-6s %s\n", $2, $1 }'
