# Which downloads of a project are wanted most? The input, below it, is
# what GitHub answers about its releases. The arguments are jq's own:
# -r prints a text without its quotes, --argjson sets a variable.
[ .[].assets[] ]
| sort_by(-.download_count)[]
| select(.download_count >= ($ARGS.named.least // 0))
| "\("▇" * (.download_count / 200 | ceil)) \(.download_count)  \(.name)"
