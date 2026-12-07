(import (scheme base) (scheme write))

;; Standard input and the arguments are the fields below the code (`inputs`);
;; `command-line` is there without an import.
(define line (read-line))
(define name (if (or (eof-object? line) (string=? line "")) "world" line))
(display "Hello, ")
(display name)
(display "!")
(newline)
(display "Arguments: ")
(write (cdr (command-line)))
(newline)
