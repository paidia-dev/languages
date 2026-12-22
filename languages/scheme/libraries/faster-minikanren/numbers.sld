;;; The relational arithmetic of The Reasoned Schemer on binary numbers, `numbers.scm` of
;;; faster-miniKanren, unmodified. It exports what the project's Racket library does.

(define-library (faster-minikanren numbers)
  (export build-num
          zeroo poso >1o
          half-addero full-addero addero gen-addero
          pluso minuso
          *o odd-*o bound-*o
          =lo <lo <=lo <o <=o
          splito /o n-wider-than-mo
          logo exp2o base-three-or-moreo repeated-mulo expo)
  (import (scheme base) (faster-minikanren))
  (include "numbers.scm"))
