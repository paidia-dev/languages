(import (scheme base) (scheme write))

;; `while` is not part of Scheme; a macro adds it. The Expanded tab shows
;; what a form becomes.
(define-syntax while
  (syntax-rules ()
    ((_ test body ...)
     (let loop ()
       (when test
         body ...
         (loop))))))

(define i 0)
(while (< i 3)
  (display i)
  (newline)
  (set! i (+ i 1)))

(define-syntax swap!
  (syntax-rules ()
    ((_ a b)
     (let ((tmp a))
       (set! a b)
       (set! b tmp)))))

(define x 1)
(define y 2)
(swap! x y)
(list x y)
