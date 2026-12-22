;; Greets each name in the input, a line each. The first argument, if
;; there is one, says how.

(defvar *greeting* (or (second ext:*unprocessed-ecl-command-args*) "Hello"))

(let ((names (loop for line = (read-line *standard-input* nil)
                   while line
                   collect line)))
  (format t "~d ~:*name~p~%" (length names))
  (format t "~{~a, ~:(~a~)!~%~}"
          (loop for name in names collect *greeting* collect name)))
