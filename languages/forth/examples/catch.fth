\ THROW leaves a word with a number, CATCH takes it: 0 if there was none.
: SHARE ( total people -- each )
  DUP 0= IF -10 THROW THEN / ;

: REPORT ( total people -- )
  ['] SHARE CATCH
  CASE
    0   OF ." Each gets " . ENDOF
    -10 OF 2DROP ." Nobody to share with" ENDOF
    ." Something else went wrong: " DUP .
  ENDCASE CR ;

12 4 REPORT
12 0 REPORT
