# Which words rhyme? Turn each one round, sort, and turn it back.
words='moon bright cat kitten light June hat mitten
night spoon balloon that written flight'

# Words with the same end now stand together. June rhymes with moon only for
# the ear: the letters do not show it.
tr ' ' '\n' <<<"$words" | rev | sort | rev |
  while read -r word; do
    end=${word: -2}
    [[ $end == "${last:-$end}" ]] || echo # a new line for a new rhyme
    printf '%s ' "$word"
    last=$end
  done
echo
