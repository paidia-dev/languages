# The data is part of this filter; with an input, the input would be `.`
[
  { name: "Ada Lovelace", born: 1815, fields: ["mathematics", "computing"] },
  { name: "Emmy Noether", born: 1882, fields: ["mathematics", "physics"] },
  { name: "Grace Hopper", born: 1906, fields: ["computing"] }
]
# Those in computing, each as a smaller object.
| map(select(.fields | index("computing")))
| map({ name, century: (.born / 100 | ceil) })
