\ The arm of a robot is 90 cm long. THROW leaves all words with a
\ number, up to the CATCH around them, which says 0 if all went well.
: REACH ( cm -- )
  DUP 90 > IF 1 THROW THEN
  ." Got it at " . ." cm" CR ;

: GRAB ( cm -- )
  ['] REACH CATCH IF DROP ." That is too far away" CR THEN ;

35 GRAB
120 GRAB
70 GRAB
