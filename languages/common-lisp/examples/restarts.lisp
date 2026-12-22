;; A function that meets a problem offers ways to go on; its caller
;; chooses one.

(define-condition bad-line (error)
  ((line :initarg :line :reader line))
  (:report (lambda (condition stream)
             (format stream "~s is no number" (line condition)))))

(defun read-number (line)
  (restart-case (or (parse-integer line :junk-allowed t)
                    (error 'bad-line :line line))
    (use-value (value) value)
    (skip () nil)))

(defun total (lines)
  (reduce #'+ (remove nil (mapcar #'read-number lines))))

(defparameter *lines* '("1" "two" "3"))

;; Skip what is no number, or count it as 100: `total' stays the same.
(handler-bind ((bad-line (lambda (condition)
                           (format t "~a: skipped~%" condition)
                           (invoke-restart 'skip))))
  (total *lines*))

(handler-bind ((bad-line (lambda (condition)
                           (declare (ignore condition))
                           (invoke-restart 'use-value 100))))
  (total *lines*))

;; `handler-case' gives up the computation instead.
(handler-case (total *lines*)
  (bad-line (condition) (format nil "given up: ~a" condition)))

;; Integers and ratios are exact.
(/ (expt 2 100) 3)
