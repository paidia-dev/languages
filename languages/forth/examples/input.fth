\ ACCEPT reads a line of the input below the code, and says how long it is.
CREATE WHO 80 ALLOT
VARIABLE LENGTH

: ASK ( -- ) WHO 80 ACCEPT LENGTH ! ;
: GREET ( -- )
  ." Hello, "
  LENGTH @ IF WHO LENGTH @ TYPE ELSE ." whoever you are" THEN
  ." !" CR ;

ASK GREET
