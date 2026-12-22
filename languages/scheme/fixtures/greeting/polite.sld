;;; A library of a site's own, for checks.scheme-libraries (docs/plan.md L62).
(define-library (greeting polite)
  (export hello (rename double twice))
  (import (scheme base))
  (include "polite-impl.scm")
  (begin
    ;; The text, two times.
    (define double (lambda (text) (string-append text text)))))
