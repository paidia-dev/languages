#!/usr/bin/env bash
# A backup that copies only what is new. The files are left under the output.
backup() {
  echo "$1:"
  find home -type f | sort | while read -r file; do
    copy=copies/${file#home/}
    if [[ ! -e $copy ]]; then
      echo "  new      ${file#home/}"
    elif ! cmp -s "$file" "$copy"; then
      echo "  changed  ${file#home/}"
    else
      continue
    fi
    mkdir -p "$(dirname "$copy")"
    cp "$file" "$copy"
  done
}

mkdir -p home/letters
echo 'Buy bread' > home/todo.txt
echo 'Dear Ida' > home/letters/ida.txt
backup Monday

echo 'and milk' >> home/todo.txt
echo 'Dear Bo' > home/letters/bo.txt
backup Tuesday

backup Wednesday
echo '  nothing to do'
