;;;; Loads the chapters of the ANSI test suite that the arguments name and runs their tests
;;;; (ansi.check.ts; natively with `ecl --shell ansi.lisp <chapter>...' in the suite's folder).

(ext:install-bytecodes-compiler)
(ext:package-lock "COMMON-LISP" nil)
;; The suite sets it, of ECL's compiler to C.
(export (intern "*SUPPRESS-COMPILER-MESSAGES*" "C") "C")
(setq *compile-verbose* nil *load-verbose* nil *compile-print* nil)
(defvar *chapters* (rest ext:*unprocessed-ecl-command-args*))

(load "gclload1.lsp")
(in-package :cl-test)
(dolist (chapter cl-user::*chapters*)
  (load (format nil "~a/load.lsp" chapter)))
(dolist (note '(:nil-vectors-are-strings :allow-nil-arrays :make-condition-with-compound-name
                :no-floating-point-underflow-by-default))
  (ignore-errors (rt:disable-note note)))
(rt:do-tests)
(terpri)
