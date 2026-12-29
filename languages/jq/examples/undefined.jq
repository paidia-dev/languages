# Which countries have several official languages? `filter` is a word of
# JavaScript: in jq it is `map(select(…))`. The unknown name is marked.
[ { country: "Denmark", official: 1 },
  { country: "Switzerland", official: 4 },
  { country: "South Africa", official: 12 } ]
| filter(.official > 1)
