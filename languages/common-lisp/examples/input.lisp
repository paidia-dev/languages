;; A calculator that knows no rounding. Each line of the input is Lisp, so
;; `read` takes it apart and `eval` works it out. Fractions stay fractions.

(loop for form = (read *standard-input* nil)
      while form
      do (let ((value (eval form)))
           (format t "~(~s~) = ~a~@[ ≈ ~,4f~]~%" form value
                   (and (typep value 'ratio) value))))
