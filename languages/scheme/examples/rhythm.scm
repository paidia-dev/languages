(import (scheme base) (scheme write) (srfi 1))

;; Three beats in eight steps, as far apart as they can be. Songs from
;; Cuba to Bulgaria use such rhythms, and Euclid's way to share finds them.

(define (share heads tails)
  ;; Each head takes a tail, until at most one kind of tail is left over.
  (if (<= (length tails) 1)
      (concatenate (append heads tails))
      (let ((n (min (length heads) (length tails))))
        (share (map append (take heads n) (take tails n))
               (append (drop heads n) (drop tails n))))))

(define (rhythm beats steps)
  (share (make-list beats '("x"))
         (make-list (- steps beats) '("·"))))

(define (show name beats steps)
  (for-each display (append (rhythm beats steps) (list "  " name)))
  (newline))

(show "tresillo, Cuba" 3 8)
(show "cinquillo, Cuba" 5 8)
(show "a West African bell" 7 12)
(show "ruchenitsa, Bulgaria" 3 7)
