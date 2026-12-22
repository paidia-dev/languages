;;; It must not build: nothing defines `shout` (checks.scheme-libraries).
(define-library (broken)
  (export hello)
  (import (scheme base))
  (begin
    (define (hello name) (shout name))))
