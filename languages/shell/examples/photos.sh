#!/usr/bin/env bash
# Which photos are there twice? Two files with the same checksum are the same.
mkdir photos
printf 'waves and sand' > photos/beach.jpg
printf 'a cake' > photos/cake.jpg
printf 'waves and sand' > 'photos/holiday 7.jpg'
printf 'a mountain' > photos/summit.jpg
printf 'waves and sand' > photos/sunday.jpg

# An associative array remembers the first photo of each checksum.
declare -A first
for photo in photos/*.jpg; do
  read -r sum _ < <(sha256sum "$photo")
  if [[ -v first[$sum] ]]; then
    echo "${photo##*/} = ${first[$sum]##*/}"
    rm "$photo"
  else
    first[$sum]=$photo
  fi
done
echo "${#first[@]} photos are left."
