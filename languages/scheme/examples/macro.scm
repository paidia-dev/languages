(import (scheme base) (scheme write))

;; When is "a, or not b" true? A function gets values alone. A macro gets
;; the formula itself, so it can show it and try it with every value.
(define-syntax truth-table
  (syntax-rules ()
    ((_ (a b) formula)
     (begin
       (row 'a 'b 'formula)
       (for-each
         (lambda (a)
           (for-each (lambda (b) (row a b formula))
                     '(#t #f)))
         '(#t #f))
       (newline)))))

(define (cell x)
  (let ((text (cond ((symbol? x) (symbol->string x)) (x "yes") (else "no"))))
    (string-append text (make-string (- 6 (string-length text)) #\space))))

(define (row a b result)
  (display (cell a))
  (display (cell b))
  (display (if (pair? result) result (cell result)))
  (newline))

(truth-table (a b) (or a (not b)))
(truth-table (rain sun) (not (and rain sun)))
