;; What about a spoiled ballot? The function that counts does not decide: it
;; offers ways to go on, and its caller takes one. The result depends on it.

(define-condition spoiled (error)
  ((ballot :initarg :ballot :reader ballot))
  (:report (lambda (condition stream)
             (format stream "~s names nobody" (ballot condition)))))

(defun read-ballot (ballot)
  (restart-case
      (if (member ballot '("Ada" "Ben") :test #'string=)
          ballot
          (error 'spoiled :ballot ballot))
    (leave-out () nil)
    (count-as (name) name)))

(defun result (ballots)
  (let ((names (mapcar #'read-ballot ballots)))
    (format nil "Ada ~d, Ben ~d"
            (count "Ada" names :test #'equal)
            (count "Ben" names :test #'equal))))

(defparameter *ballots* '("Ada" "Ben" "ben!" "Ada" "Ben" "B" "Ada"))

;; The strict count leaves out what is not quite right.
(handler-bind ((spoiled (lambda (c) (declare (ignore c))
                          (invoke-restart 'leave-out))))
  (result *ballots*))

;; The kind one asks what the voter meant.
(handler-bind ((spoiled (lambda (c)
                          (when (char-equal (char (ballot c) 0) #\b)
                            (invoke-restart 'count-as "Ben")))))
  (result *ballots*))

;; `handler-case` gives up the whole count.
(handler-case (result *ballots*)
  (spoiled (c) (format nil "No result: ~a." c)))
