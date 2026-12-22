;;; miniKanren for the Scheme package: faster-miniKanren's own `mk.scm`, unmodified but for `[` and
;;; `]`, which Chibi-Scheme does not read as parentheses (pack-library.ts). The project supports
;;; Racket, Chez Scheme and Guile; this file and `r6rs.scm` give it, in R7RS, the names of R6RS
;;; that its file for the last two, `mk-vicare.scm`, needs. It exports what the project's Racket
;;; library does.

(define-library (faster-minikanren)
  (export run run* defrel
          == =/=
          fresh conde
          symbolo numbero stringo
          absento
          project
          succeed fail
          var? always-wrap-reified?)
  (import (except (scheme base) define-record-type)
          (rename (only (scheme base) define-record-type) (define-record-type define-record))
          (rename (only (scheme base) + - < = max)
                  (+ fx+) (- fx-) (< fx<?) (= fx=?) (max fxmax))
          (scheme cxr)
          (scheme write)
          (only (srfi 1) any every filter)
          (only (srfi 95) sort)
          (rename (only (srfi 151) bitwise-and arithmetic-shift)
                  (bitwise-and fxand) (arithmetic-shift fxsll))
          (only (chibi) fixnum? er-macro-transformer))
  (include "faster-minikanren/r6rs.scm"
           "faster-minikanren/mk-vicare.scm"
           "faster-minikanren/mk.scm"))
