#!/usr/bin/env bash
usage() { echo "usage: ${0##*/} [-v] [-n NAME] FILE..." >&2; return 2; }
main() {
  local OPTIND opt verbose=0 name=world
  while getopts ':vn:h' opt; do
    case $opt in
      v) ((verbose++)) ;;
      n) name=$OPTARG ;;
      h) usage; return ;;
      :) echo "-$OPTARG needs an argument" >&2; return 1 ;;
      \?) echo "unknown -$OPTARG" >&2; usage; return ;;
    esac
  done
  shift $((OPTIND - 1))
  echo "verbose=$verbose name=$name files=($*) n=$#"
}
main -vv -n Ada x "y z"; main -n; echo "rc $?"; main -q; echo "rc $?"
