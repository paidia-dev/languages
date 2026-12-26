(import (scheme base) (scheme write) (scheme process-context))

;; Greets the name in the input, then shows the arguments. The first of
;; `(command-line)` is the program's own name.
(define line (read-line))
(define name (if (or (eof-object? line) (string=? line "")) "world" line))
(display "Hello, ")
(display name)
(display "!")
(newline)
(display "Arguments: ")
(write (cdr (command-line)))
(newline)
