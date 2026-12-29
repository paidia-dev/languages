; Your code: Check runs the exercise's tests on it. Is every bracket closed,
; and by one of its own kind?
(define (balanced? text)
  (let check ((cs (string->list text)) (open '()))
    (cond ((null? cs) (null? open))
          ((assv (car cs) '((#\( . #\)) (#\[ . #\]) (#\{ . #\})))
           => (lambda (pair) (check (cdr cs) (cons (cdr pair) open))))
          ((memv (car cs) '(#\) #\] #\}))
           (and (pair? open)
                (char=? (car cs) (car open))
                (check (cdr cs) (cdr open))))
          (else (check (cdr cs) open)))))

(balanced? "(define (f x) [vector-ref x 0])")
