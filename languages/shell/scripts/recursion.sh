#!/usr/bin/env bash
hanoi() { local n=$1 a=$2 b=$3 c=$4; ((n)) || return 0; hanoi $((n-1)) $a $c $b; ((moves++)); hanoi $((n-1)) $c $b $a; }
moves=0; hanoi 8 A B C; echo $moves
fib() { (($1<2)) && { echo $1; return; }; echo $(( $(fib $(($1-1))) + $(fib $(($1-2))) )); }; fib 10
primes() { local n i; for ((n=2;n<=$1;n++)); do for ((i=2;i*i<=n;i++)); do ((n%i==0)) && continue 2; done; printf '%d ' $n; done; echo; }; primes 60
