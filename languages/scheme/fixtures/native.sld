;;; It must not build: `twice` is in C, which no page can load (checks.scheme-libraries).
(define-library (native)
  (export twice)
  (import (chibi))
  (include-shared "native"))
