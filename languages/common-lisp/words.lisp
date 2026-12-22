;;;; Prints what ECL knows of the names a program can use, one JSON array a line: the name, its
;;;; package, what it is, its parameters and its documentation (words-json.ts); or, with libraries as
;;;; arguments, the same of the names their packages export (library.ts).

(defun json (value)
  (if (null value)
      (write-string "null")
      (progn
        (write-char #\")
        (loop for c across value do
          (cond ((find c "\"\\") (format t "\\~a" c))
                ((< (char-code c) 32) (format t "\\u~4,'0x" (char-code c)))
                (t (write-char c))))
        (write-char #\"))))

(defun parameters (symbol)
  (multiple-value-bind (list known) (ext:function-lambda-list symbol)
    (and known
         (let ((*print-case* :downcase) (*package* (symbol-package symbol)) (*print-pretty* nil))
           (princ-to-string (or list "()"))))))

(defun entries (symbol)
  "What SYMBOL is, each as (kind parameters documentation)."
  (append
   (cond ((special-operator-p symbol)
          (list (list "special operator" nil (documentation symbol 'function))))
         ((macro-function symbol)
          (list (list "macro" (parameters symbol) (documentation symbol 'function))))
         ((fboundp symbol)
          (list (list (if (typep (fdefinition symbol) 'generic-function) "generic function" "function")
                      (parameters symbol) (documentation symbol 'function)))))
   (cond ((constantp symbol) (list (list "constant" nil (documentation symbol 'variable))))
         ((or (boundp symbol) (si:specialp symbol))
          (list (list "variable" nil (documentation symbol 'variable)))))
   (cond ((find-class symbol nil)
          (list (list (if (subtypep symbol 'condition) "condition" "class")
                      nil (documentation symbol 'type))))
         ((documentation symbol 'type) (list (list "type" nil (documentation symbol 'type)))))))

(defun packages-of (libraries)
  (let ((before (list-all-packages)))
    (mapc #'require libraries)
    (mapcar #'package-name (set-difference (list-all-packages) before))))

(dolist (package (let ((libraries (rest ext:*unprocessed-ecl-command-args*)))
                   (if libraries
                       (packages-of libraries)
                       '("COMMON-LISP" "EXT" "CLOS" "GRAY"))))
  (let ((symbols '()))
    (do-external-symbols (symbol package)
      (when (or (string= package "COMMON-LISP")
                (not (eq (nth-value 1 (find-symbol (symbol-name symbol) "COMMON-LISP")) :external)))
        (push symbol symbols)))
    (dolist (symbol (sort symbols #'string< :key #'symbol-name))
      (loop for (kind parameters documentation) in (or (entries symbol) '(("symbol" nil nil))) do
        (write-char #\[)
        (json (string-downcase symbol)) (write-char #\,)
        (json package) (write-char #\,)
        (json kind) (write-char #\,)
        (json parameters) (write-char #\,)
        (json documentation)
        (write-line "]")))))
