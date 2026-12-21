\ A number with an E in it is a float, on a stack of its own.
6 SET-PRECISION                 \ the digits F. prints

\ {: names -- :} gives names to what a word takes from the stack.
: HERON {: times -- :} ( F: x -- root )
  FDUP                          \ x, and a first guess
  times 0 DO
    FOVER FOVER F/ F+ 2E F/     \ the mean of the guess and x / guess
  LOOP
  FSWAP FDROP ;

2E 6 HERON F. CR
2E FSQRT F. CR

\ Small letters do as well.
: circle ( f: radius -- area ) fdup f* pi f* ;
2.5e circle f. cr

\ What is left when the program ends is shown below its output.
1.5e 0.25e
