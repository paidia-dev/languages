# The licence and copyright texts of every crate a WebAssembly module links,
# for its package: MIT, BSD and the like ask that copies carry them.
#
#   bash notices.sh <cargo-metadata.json> <spdx-text-dir> > THIRD-PARTY-NOTICES.txt
#
# For each crate from a registry or a git source (not the package's own): its
# LICENSE*, LICENCE*, COPYING*, NOTICE* and COPYRIGHT* files; a crate with
# none gets the SPDX texts of the licences it declares. Identical texts are
# written once, with every crate that carries them.
set -euo pipefail
metadata=$1
spdx=$2

declare -A text_of crates_of
order=()

while IFS=$'\t' read -r name version license manifest; do
  dir=$(dirname "$manifest")
  mapfile -t files < <(find -L "$dir" -maxdepth 1 -type f \
    \( -iname 'LICEN[CS]E*' -o -iname 'COPYING*' -o -iname 'NOTICE*' -o -iname 'COPYRIGHT*' \) | sort)
  if [ ${#files[@]} -eq 0 ]; then
    for id in $(tr '()/' '   ' <<<"$license"); do
      case $id in OR | AND | WITH) ;; *) [ -e "$spdx/$id.txt" ] && files+=("$spdx/$id.txt") ;; esac
    done
  fi
  if [ ${#files[@]} -eq 0 ]; then
    echo "notices.sh: no licence text for $name $version ($license)" >&2
    exit 1
  fi
  for f in "${files[@]}"; do
    hash=$(sha256sum <"$f" | cut -c1-16)
    if [ -z "${text_of[$hash]+x}" ]; then
      text_of[$hash]=$f
      order+=("$hash")
    fi
    crates_of[$hash]="${crates_of[$hash]:-}${crates_of[$hash]:+, }$name $version"
  done
done < <(jq -r '. as $m | ($m.resolve.nodes | map(.id)) as $ids
  | $m.packages | map(select(.id as $i | $ids | index($i)) | select(.source != null))
  | sort_by(.name, .version) | .[]
  | [.name, .version, (.license // ""), .manifest_path] | @tsv' "$metadata")

echo "Third-party notices: the licence and copyright texts of the crates this module links."
for hash in "${order[@]}"; do
  printf '\n==== %s ====\n\n' "${crates_of[$hash]}"
  cat "${text_of[$hash]}"
done
