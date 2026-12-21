#!/usr/bin/env bash
# A script that a test can source for its functions, and one that it sources itself.
main() { echo "main in ${BASH_SOURCE[0]##*/} from ${FUNCNAME[1]}, $# arguments"; }
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
cat > lib.sh <<'EOF'
greet() { echo "hello from ${BASH_SOURCE[0]}, called in ${BASH_SOURCE[1]##*/}"; }
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then echo "run"; else echo "sourced, ${#BASH_SOURCE[@]} deep"; fi
EOF
source ./lib.sh; greet; bash lib.sh; echo "${#BASH_SOURCE[@]}"
