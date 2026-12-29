#!/usr/bin/env bash
# The subtitles come too early. Shift them all by two seconds, or by the
# seconds of an argument. The subtitles are the lines of the input.
shift_by=${1:-2}

later() {
  local h m s
  IFS=: read -r h m s <<<"$1"
  # 10# reads 08 as a decimal number: a leading 0 would make it octal.
  local t=$((10#$h * 3600 + 10#$m * 60 + 10#$s + shift_by))
  printf '%02d:%02d:%02d' $((t / 3600)) $((t / 60 % 60)) $((t % 60))
}

time='([0-9:]{8}),([0-9]{3})'
both="^$time --> $time\$"
while read -r line || [[ -n $line ]]; do
  if [[ $line =~ $both ]]; then
    match=("${BASH_REMATCH[@]}")
    line="$(later "${match[1]}"),${match[2]} --> $(later "${match[3]}"),${match[4]}"
  fi
  echo "$line"
done
