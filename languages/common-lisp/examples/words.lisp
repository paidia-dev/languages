;; How often each word occurs, the most frequent first.

(defun words (text)
  "The words of TEXT, in small letters."
  (loop with start = 0
        for end = (position-if-not #'alpha-char-p text :start start)
        when (< start (or end (length text)))
          collect (string-downcase (subseq text start end))
        while end
        do (setf start (1+ end))))

(defun count-words (text)
  (let ((counts (make-hash-table :test #'equal)))
    (dolist (word (words text))
      (incf (gethash word counts 0)))
    (sort (loop for word being the hash-keys of counts using (hash-value n)
                collect (cons word n))
          (lambda (a b)
            (or (> (cdr a) (cdr b))
                (and (= (cdr a) (cdr b)) (string< (car a) (car b))))))))

(loop for (word . n)
        in (count-words "The cat saw the dog, and the dog saw the bird.")
      do (format t "~5a ~d~%" word n))

;; The value of a form is shown when it says something.
(reduce #'+ (count-words "one two two") :key #'cdr)
