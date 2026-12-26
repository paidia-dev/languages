\ SPDX-License-Identifier: MIT OR Apache-2.0
\
\ T{ ... -> ... }T of the Forth standard's tests, for `require ttester.fs`, by this package: Gforth's
\ file of the name has a licence of its own. What stands before `->` must leave on the stacks what
\ stands after it. A test that fails prints its line, and the program goes on; #ERRORS counts them.
\ Floats must be the same, or nearly so after SET-NEAR: within REL-NEAR of each other, or ABS-NEAR.
\ TESTING heads a section: the rest of its line is a comment, which is printed after TRUE VERBOSE !.

get-current wordlist dup constant ttester-words set-current
ttester-words >order

variable cells-before  variable cells-got  create got 64 cells allot
variable floats-before  variable floats-got  create fgot 32 floats allot
variable near?

dup set-current
variable #errors  0 #errors !
variable verbose  false verbose !
: testing ( "text<eol>" -- )
    verbose @ if  source type cr  then  postpone \ ;
fvariable rel-near  1e-12 rel-near f!
fvariable abs-near  0e abs-near f!
: set-exact ( -- ) near? off ;
: set-near ( -- ) near? on ;
ttester-words set-current

: same-floats? ( r1 r2 -- flag )
    near? @ 0= if  0e f~ exit  then
    fover fover rel-near f@ fnegate f~ if  fdrop fdrop true exit  then
    abs-near f@ f~ ;
\ Empties the stacks down to where the test began.
: clean ( ... -- )
    begin  depth cells-before @ >  while  drop  repeat
    begin  depth cells-before @ <  while  0  repeat
    begin  fdepth floats-before @ >  while  fdrop  repeat
    begin  fdepth floats-before @ <  while  0e  repeat ;
: wrong ( ... c-addr u -- )
    1 #errors +!  type source type cr  clean ;
\ Whether the stacks hold what was kept, which it takes off them.
: as-kept? ( ... -- flag )
    true  cells-got @ 0 ?do  swap got i cells + @ = and  loop
    floats-got @ 0 ?do  fgot i floats + f@ same-floats? and  loop ;

dup set-current
: t{ ( -- ) depth cells-before !  fdepth floats-before ! ;
: -> ( ... -- )
    depth cells-before @ - 0 max 64 min cells-got !
    fdepth floats-before @ - 0 max 32 min floats-got !
    cells-got @ 0 ?do  got i cells + !  loop
    floats-got @ 0 ?do  fgot i floats + f!  loop
    clean ;
: }t ( ... -- )
    depth cells-before @ - cells-got @ <>
    fdepth floats-before @ - floats-got @ <> or if
	s" WRONG NUMBER OF RESULTS: " wrong exit
    then
    as-kept? 0= if  s" INCORRECT RESULT: " wrong  then ;

previous drop
