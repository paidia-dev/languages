(import (scheme base) (scheme write))

;; One bracket is missing at the end of `countdown`, so the last line has
;; become a part of it.
(define (countdown n)
  (display n)
  (newline)
  (if (> n 0) (countdown (- n 1)))

(countdown 3)
