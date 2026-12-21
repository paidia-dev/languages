#!/usr/bin/env bash
# Files live in memory. What the script leaves behind is shown under its output.
mkdir -p notes/old
echo "milk, eggs" > notes/shopping.txt
printf 'TODO: %s\n' "water the plants" "call Ada" > notes/today.txt
echo "TODO: nothing" > notes/old/yesterday.txt

echo "Notes with something to do:"
find notes -name '*.txt' -print0 | sort -z | xargs -0 grep -c TODO

sed -i 's/^TODO/DONE/' notes/today.txt
while IFS=: read -r state task; do
  echo "$state ->$task"
done < notes/today.txt

rm -r notes/old
