;;;; A library of a site's own, for the common-lisp-libraries check. It asks for another.

(defpackage "GREETINGS"
  (:use "COMMON-LISP")
  (:export "GREET" "WITH-GREETING" "*GREETING*"))
(in-package "GREETINGS")

(require "endings")

(defvar *greeting* "Hello" "The word a greeting begins with.")

(defun greet (name)
  "The greeting of NAME, a string."
  (endings:ended (format nil "~a, ~a" *greeting* name)))

(defmacro with-greeting ((word) &body body)
  "Evaluates BODY with WORD as the greeting."
  `(let ((*greeting* ,word)) ,@body))

(provide "GREETINGS")
