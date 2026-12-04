(import (scheme base) (scheme write) (scheme inexact) (srfi 1))

;; A record type, and a library beyond R7RS-small: SRFI 1 for `fold`.
(define-record-type point
  (make-point x y)
  point?
  (x point-x)
  (y point-y set-point-y!))

(define (distance p)
  (sqrt (+ (square (point-x p)) (square (point-y p)))))

(define p (make-point 3 4))
(distance p)
(set-point-y! p 0)
(distance p)
(fold + 0 (map point-x (list p (make-point 10 0))))
