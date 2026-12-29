;; Write a number in words, count
;; its letters, and do the same
;; with that count. Where does it
;; end?

(defun words (n)
  (format nil "~r" n))

(defun letters (n)
  (count-if #'alpha-char-p (words n)))

(defun walk (n)
  (format t "~d: ~a" n (words n))
  (loop until (= n 4)
        do (setf n (letters n))
           (format t " → ~a" (words n)))
  (terpri))

(dolist (n '(1 7 23 100 1000000))
  (walk n))
