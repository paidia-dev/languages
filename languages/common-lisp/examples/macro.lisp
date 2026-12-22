;; A macro writes the code that is compiled. Put the cursor in a use of
;; it and open "Expanded" to see what it wrote.

(defmacro while (test &body body)
  "Evaluates BODY as long as TEST is true."
  `(loop
     (unless ,test (return))
     ,@body))

(defmacro with-steps ((name start) &body body)
  "Evaluates BODY with NAME counting from START, and says how far."
  (let ((from (gensym "FROM")))
    `(let* ((,from ,start) (,name ,from))
       ,@body
       (format t "~d steps~%" (- ,name ,from)))))

;; The Collatz sequence of 27, whose length is known: 111 steps.
(let ((n 27))
  (with-steps (i 0)
    (while (/= n 1)
      (setf n (if (evenp n) (/ n 2) (1+ (* 3 n))))
      (incf i))))
