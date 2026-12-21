\ A word that makes words: CREATE makes one, DOES> says what it will do.
: ARRAY ( size "name" -- )
  CREATE CELLS ALLOT
  DOES> ( index -- addr ) SWAP CELLS + ;

10 ARRAY FIB

: FILL-FIB ( -- )
  0 0 FIB !  1 1 FIB !
  10 2 DO  I 1- FIB @  I 2 - FIB @  +  I FIB !  LOOP ;

: SHOW ( -- ) 10 0 DO  I FIB @ .  LOOP ;

FILL-FIB SHOW
