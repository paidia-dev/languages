\ What you type is a program too, in words made for it. Add up times:
\ 1 hours 50 minutes 25 minutes
: hours ( sum n -- sum )  60 * + ;
: minutes ( sum n -- sum )  + ;

CREATE LINE 80 ALLOT
: SUM ( -- minutes )
  0  LINE DUP 80 ACCEPT EVALUATE ;

SUM 60 /MOD  . ." hours and " . ." minutes" CR
