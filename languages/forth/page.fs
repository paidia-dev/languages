\ SPDX-License-Identifier: GPL-3.0-or-later
\
\ What the image holds beside Gforth: how a run reads the program (playground.c, engine.ts).

warnings @ warnings off
\ The input is no terminal: a line of it is taken as it is, without the line editor's echo.
: accept ( c-addr +n1 -- +n2 ) stdin read-line throw drop ;
\ Nobody types a next line here: the run ends.
: quit ( -- ) 0 (bye) ;
warnings !

\ The rest is in a word list of its own, which a program does not search.
wordlist constant page-words
get-current  page-words >order definitions

\ `,` and its like look for the dictionary's end, where Gforth has a guard page.
: page-allot ( n -- addr )
    dp @ tuck +  dup dictionary-end u> -8 and throw  dp ! ;
' page-allot ' small-allot replace-word

\ SEE of a word that the engine has in C: Gforth would show its machine code, which no address leads
\ to here.
also see-voc
: page-seecode ( xt -- )
    s" Primitive" .defname ." \ part of the engine, written in C" cr ;
' page-seecode ' seecode replace-word
previous

\ A failed assertion is said on stderr, where the worker counts the lines as the reader does.
: page-assert ( flag view -- )
    swap IF  drop  ELSE
	[: cr .sourceview ." : failed assertion" cr ;] do-debug  true abort" assertion failed"
    THEN ;
' page-assert ' (end-assert) replace-word

\ A warning ends its line, so that it is shown at once.
:noname ( flag xt -- )
    over warnings @ 0<> and >r  defers ?warning  r> IF  ['] cr do-debug  THEN ; is ?warning

\ A cell keeps the lower 32 bits of a number: one that has more gets a warning.
: page-large? ( c-addr u -- flag )
    over c@ [char] ' = IF  2drop false EXIT  THEN
    >num-warnings @ base @ 2>r
    sign? >r getbase sign? r> or >r
    0e bounds ?DO  I c@ digit? IF  base @ s>f f* s>f f+  THEN  LOOP
    r> IF  2147483648e  ELSE  4294967295e  THEN  f>
    2r> base ! >num-warnings ! ;
: page-number ( c-addr u -- translation )
    2dup 2>r rec-number  dup translate-cell = 2r@ rot IF  page-large?  ELSE  2drop false  THEN
    2r> rot [: 2dup type ."  does not fit a cell of 32 bits" ;] ?warning 2drop ;
:noname ( -- )
    ['] rec-forth defer@ $@ bounds ?DO
	I @ ['] rec-number = IF  ['] page-number I !  THEN
    cell +LOOP ; execute

\ The line of the program that is read, and whether the reading came to its end. A word that
\ drops its own return address can end it early, without a word from Gforth.
: page-line? ( -- flag ) sourcefilename s" main.fs" str= ;
variable page-line
:noname ( -- )
    defers before-line  page-line? IF  sourceline# page-line !  THEN ; is before-line
variable page-read
:noname ( -- )
    defers eof-warning  page-line? IF  source nip 0= page-read !  THEN ; is eof-warning

\ Gforth says nothing of ABORT, the number -1: here it has a text, as ABORT" has.
create page-aborted ," the program stopped itself with ABORT"
: page-error ( n -- )
    dup -1 = IF  drop -2 page-aborted abort-string !  THEN
    \ The byte 0 on stderr says that Gforth's report follows. It fails itself where the text it
    \ would show is at an address that is none: then the reason is all of it.
    0 stderr emit-file drop
    dup >r ['] DoError catch IF  drop r@ .error  THEN  rdrop ;

\ The steps of a run (engine.ts, `Moment'). Before each word of the program, Gforth's hook tells
\ where the reading is and what is on the stacks. Before a word of a definition it also compiles a
\ call that tells the same when the definition runs, as ~~ would.
create page-moment 7 cells allot
: page-tell ( line offset kind -- )
    page-moment !  page-moment cell+ 2!
    sp@ page-moment 3 cells + !  fp@ page-moment 4 cells + !
    here page-moment 5 cells + !  latestnt >body page-moment 6 cells + !
    page-moment 7 cells stderr write-file drop ;
: page-watch ( -- )
    page-line? 0= IF  EXIT  THEN
    sourceline# >in @  state @ 0= IF  1 page-tell EXIT  THEN
    2dup 2 page-tell  swap ]] literal literal 3 page-tell [[ ;
: watch-page ( -- )  ['] page-watch is before-word ;

\ The program's text is the file main.fs. What the run ends with: 0 for BYE and QUIT, or the
\ line and, above it, 1 after an error, 2 at the end, where the stacks are the program's, 3 at
\ one that came early, 4 at one in the middle of a definition.
: page-bye ( n -- ) 24 lshift page-line @ or (bye) ;
: run-page ( -- )
    page-line off  page-read off
    [: s" main.fs" included ;] catch
    dup -56 = IF  0 (bye)  THEN
    ?dup IF  page-error 1 page-bye  THEN
    state @ IF  4 page-bye  THEN
    page-read @ IF  2  ELSE  3  THEN  page-bye ;

previous set-current
