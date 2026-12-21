#!/usr/bin/env bash
PS3='pick: '; select x in red green quit; do case $x in quit) break;; "") echo bad;; *) echo "you: $x";; esac; done <<< $'1\n9\n3'
read -rp 'name? ' n <<< Ada; echo "hi $n"; while read -r a b _; do echo "$b $a"; done <<< $'1 2 3\n4 5 6'
