;; A save point, as in a game:
;; call/cc makes "all that comes
;; next" a value. Call it to go
;; back there.
(import (scheme base) (scheme write))

(define saved #f)

(define (save-point first)
  (call/cc (lambda (rest) (set! saved rest) first)))

(define (say . words)
  (for-each display words)
  (newline))

(define (cave)
  (say "The cave has three doors. (Saved.)")
  (let ((door (save-point 1)))
    (say "You open door " door " ...")
    (case door
      ((1) (say "  a dragon eats you.") (saved 2))
      ((2) (say "  you fall into a pit.") (saved 3))
      (else (say "  and there is the treasure!")))))

(cave)
