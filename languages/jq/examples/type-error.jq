# How long are these rivers together? One of the lengths is a text.
# The first sum makes a number of each, the second takes them as they
# are.
[ { river: "Nile", km: 6650 },
  { river: "Amazon", km: "6,400" },
  { river: "Yangtze", km: 6300 } ]
| (map(.km | tostring | gsub(","; "") | tonumber) | add),
  (map(.km) | add)
