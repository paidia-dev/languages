;; An error that nothing handles ends the run, with its place, its type
;; and the functions that were being called.

(defun average (numbers)
  (/ (reduce #'+ numbers) (length numbers)))

(defun report (name numbers)
  (format t "~a: ~a~%" name (average numbers)))

(report "Two numbers" '(1 2))
(report "None" '())
(report "Never" '(3))
