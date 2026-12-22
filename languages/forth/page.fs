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
