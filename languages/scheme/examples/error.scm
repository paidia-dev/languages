(import (scheme base) (scheme write))

(define (average xs)
  (/ (apply + xs) (length xs)))

(display (average '(1 2 3)))
(newline)
(display (averge '(4 5 6)))
(newline)
