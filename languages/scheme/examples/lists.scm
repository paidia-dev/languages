(import (scheme base) (scheme write))

;; Recursion on lists. A top-level expression prints its value.
(define (sum xs)
  (if (null? xs)
      0
      (+ (car xs) (sum (cdr xs)))))

(define (my-map f xs)
  (if (null? xs)
      '()
      (cons (f (car xs)) (my-map f (cdr xs)))))

(define (range from to)
  (if (>= from to)
      '()
      (cons from (range (+ from 1) to))))

(sum (range 1 11))
(my-map (lambda (n) (* n n)) (range 1 6))
(display "done")
(newline)
