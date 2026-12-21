\ Words act on a stack: a number puts itself on it, a word takes what it needs.
.( Hello, world!) CR

2 3 + .        \ 5
10 3 /MOD . .  \ the quotient 3, then the remainder 1
CR

: SQUARE ( n -- n*n ) DUP * ;
12 SQUARE .

\ What is left when the program ends is shown below its output.
1 2 3
