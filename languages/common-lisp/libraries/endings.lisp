;;;; The library that greetings.lisp asks for.

(defpackage "ENDINGS" (:use "COMMON-LISP") (:export "ENDED"))
(in-package "ENDINGS")

(defun ended (text &optional (mark #\!))
  "TEXT with a mark at its end."
  (format nil "~a~c" text mark))

(provide "ENDINGS")
