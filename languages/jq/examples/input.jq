# The input is below the code, and the arguments are jq's own options:
# -r prints a string without its quotes, --argjson defines a variable.
.orders[]?
| select(.total >= ($ARGS.named.least // 0))
| "\(.customer): \(.total)"
