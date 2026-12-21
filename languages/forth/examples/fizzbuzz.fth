\ A definition can loop and choose; I is the loop's index.
: FIZZ? ( n -- flag ) 3 MOD 0= DUP IF ." Fizz" THEN ;
: BUZZ? ( n -- flag ) 5 MOD 0= DUP IF ." Buzz" THEN ;

: FIZZBUZZ ( limit -- )
  1+ 1 DO
    I FIZZ?  I BUZZ?  OR IF SPACE ELSE I . THEN
  LOOP ;

20 FIZZBUZZ
