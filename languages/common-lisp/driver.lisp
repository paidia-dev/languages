;;;; What the workers ask of ECL (languages/common-lisp/ecl.ts): running a program form by form,
;;;; as `load' does, with the values and the errors told apart from what it prints; expanding a
;;;; macro; the bytecode of a function; and what the compiler says of a form, for the editor.
;;;;
;;;; It answers with (tell "what" "text"), a function of playground.c.

(in-package "PLAYGROUND")

;;; What differs from ECL as it is

;; Both read commands from the input, and at its end they end the program.
(ext:package-lock "COMMON-LISP" nil)
(defmacro step (form)
  "Evaluates FORM: there is nobody to answer a stepper here."
  form)
(ext:package-lock "COMMON-LISP" t)
(defun si::tpl (&rest options)
  (declare (ignore options))
  (error "There is no listener here"))

;; The parameters that ECL's documentation has wrong, for the editor.
(loop for (name . parameters) in
      '((code-char code) (constantp form &optional environment) (digit-char weight &optional (radix 10))
        (count-if-not predicate sequence &key (start 0) end from-end key)
        (last list &optional (n 1)) (lcm &rest integers)
        (macro-function symbol &optional environment)
        (pathname-device pathname &key (case :local)) (pathname-directory pathname &key (case :local))
        (pathname-host pathname &key (case :local)) (pathname-name pathname &key (case :local))
        (pathname-type pathname &key (case :local)))
      do (ext:annotate name :lambda-list nil parameters))

;;; The program

(defvar *arguments* '())

(setf (fdefinition 'ext:command-args)
      (lambda ()
        "Returns the command line as a list of strings, ECL itself first."
        (list* "ecl" "--shell" "main.lisp" (copy-list *arguments*))))

(defparameter *defining*
  '(defun defmacro defvar defparameter defconstant defgeneric defmethod defclass defstruct deftype
    defpackage defsetf define-compiler-macro define-condition define-method-combination
    define-modify-macro define-setf-expander define-symbol-macro in-package declaim proclaim
    setf setq psetf psetq export unexport import use-package unuse-package shadow
    shadowing-import make-package delete-package provide require load ext:package-lock
    finish-output force-output clear-output clear-input sleep)
  "Operators whose value says nothing: a form that begins with one shows none.")

(defparameter *printing*
  '(print prin1 princ pprint write write-string write-line write-char write-sequence write-byte
    terpri fresh-line format)
  "Functions that print and return what they printed, or nil.")

(defun blank-end (text start)
  "Where the next form of TEXT begins: after spaces and comments."
  (let ((end (length text)))
    (loop
      (cond ((>= start end) (return end))
            ((member (char text start) '(#\Space #\Newline #\Tab #\Return #\Page)) (incf start))
            ((char= (char text start) #\;)
             (setf start (or (position #\Newline text :start start) end)))
            ((and (char= (char text start) #\#)
                  (< (1+ start) end)
                  (char= (char text (1+ start)) #\|))
             (let ((depth 0))
               (loop
                 (cond ((>= (1+ start) end) (return-from blank-end end))
                       ((string= "#|" text :start2 start :end2 (+ start 2))
                        (incf depth) (incf start 2))
                       ((string= "|#" text :start2 start :end2 (+ start 2))
                        (decf depth) (incf start 2)
                        (when (zerop depth) (return)))
                       (t (incf start))))))
            (t (return start))))))

(defun holds-itself (value)
  "Whether VALUE is inside itself, as far as `printed' looks."
  (let ((state (make-hash-table :test 'eq)))
    (labels ((shows-slots (x)
               ;; Not if a method of the program prints it.
               (let ((method (first (compute-applicable-methods #'print-object (list x t)))))
                 (eq (first (clos:method-specializers method)) (find-class 'structure-object))))
             (inside (x depth)
               (when (< depth *print-level*)
                 (typecase x
                   (cons
                    (loop repeat *print-length*
                          for rest = x then (cdr rest)
                          while (consp rest) do
                            (enter (car rest) (1+ depth))
                            (when (eq (cdr rest) x) (return-from holds-itself t))))
                   ((array t)
                    (loop for i below (min *print-length* (array-total-size x)) do
                      (enter (row-major-aref x i) (1+ depth))))
                   (structure-object
                    (when (shows-slots x)
                      (loop for nil in (clos:class-slots (class-of x)) for i from 0 do
                        (enter (si:structure-ref x (type-of x) i) (1+ depth))))))))
             (enter (x depth)
               (when (typep x '(or cons (array t) structure-object))
                 (case (gethash x state)
                   (:open (return-from holds-itself t))
                   (:done)
                   (t (setf (gethash x state) :open)
                      (inside x depth)
                      (setf (gethash x state) :done))))))
      (enter value 0)
      nil)))

(defun printed (value)
  "VALUE as a listener prints it, but no more than 200 elements of a list, and with labels if it
holds itself."
  (let* ((*print-length* (or *print-length* 200))
         (*print-level* (or *print-level* 100))
         ;; Always on, it would also label what is only there twice.
         (*print-circle* (or *print-circle* (holds-itself value))))
    (handler-case (prin1-to-string value)
      (serious-condition () "a value that cannot be printed"))))

(defvar *base* 0
  "The part of the call stack that is the driver's own.")

(defun calls ()
  "The program's functions that are being called, the innermost first."
  (let ((names '()))
    (do ((i (si::ihs-top) (si::ihs-prev i)))
        ((<= i *base*) (nreverse names))
      (let* ((function (si::ihs-fun i))
             (name (typecase function
                     (symbol function)
                     (compiled-function (si::compiled-function-name function))
                     (generic-function (clos:generic-function-name function))))
             (symbol (if (consp name) (second name) name)))
        ;; Those of Common Lisp itself are told apart: the program may have methods of theirs.
        (when (and symbol
                   (symbolp symbol)
                   (not (member (symbol-package symbol)
                                (load-time-value
                                 (mapcar #'find-package '("SI" "PLAYGROUND" "CLOS" "KEYWORD")))))
                   (not (member symbol '(eval error cerror signal warn break invoke-debugger
                                         apply funcall load))))
          (push name names))))))

(defvar *reading* nil
  "The stream a form is being read from.")

(defvar *inputs* '()
  "The streams that end with the reader's input.")

;; The input of a program that was given no text: the reader is asked for each line, or it is empty.
(defclass asking (gray:fundamental-character-input-stream)
  ((text :initform "") (at :initform 0)))

(defmethod gray:stream-read-char ((stream asking))
  (with-slots (text at) stream
    (when (= at (length text))
      (let ((line (ask)))
        (setf text (if line (format nil "~a~%" line) "") at 0)))
    (if (= at (length text)) :eof (prog1 (char text at) (incf at)))))

(defmethod gray:stream-unread-char ((stream asking) character)
  (declare (ignore character))
  (decf (slot-value stream 'at))
  nil)

(defmethod gray:stream-listen ((stream asking))
  (with-slots (text at) stream (< at (length text))))

(defmethod gray:stream-read-char-no-hang ((stream asking))
  (and (listen stream) (read-char stream)))

(defmethod gray:stream-clear-input ((stream asking))
  (with-slots (text at) stream (setf at (length text)))
  nil)

(defun decimal (number)
  "NUMBER as text, however the program has numbers printed."
  (let ((*print-base* 10) (*print-radix* nil)) (princ-to-string number)))

(defvar *end*)
(setf (documentation '*end* 'variable) "What is thrown to when the run ends.")

(defun words-of (condition)
  "The text of CONDITION, as the debugger prints it."
  (handler-case
      (let ((*print-length* 16) (*print-level* 8) (*print-circle* t) (*print-pretty* nil)
            (*print-readably* nil))
        (cond ((and (typep condition 'end-of-file)
                    (member (stream-error-stream condition) *inputs*))
               "The program read past the end of its input")
              ;; ECL has no words for these: `#<a DIVISION-BY-ZERO 0x13e7860>'.
              ((typep condition 'arithmetic-error)
               (if (ignore-errors (arithmetic-error-operation condition))
                   (format nil "~a in (~a~{ ~s~})" (type-of condition)
                           (arithmetic-error-operation condition)
                           (arithmetic-error-operands condition))
                   (typecase condition
                     (division-by-zero "A division by zero")
                     (floating-point-overflow "The result is too large for a float")
                     (floating-point-invalid-operation "The result is not a number")
                     (t "The result is no number that there is"))))
              (t (string-right-trim '(#\Newline #\Space) (princ-to-string condition)))))
    (serious-condition () "an error that cannot be printed")))

(defun end-with (condition)
  "Tells CONDITION, which nothing in the program handled, and ends the run."
  (when *reading*
    (tell "at" (decimal (file-position *reading*))))
  (when (typep condition 'ext:stack-overflow)
    (tell "deep" (decimal (- (si::ihs-top) *base*)))
    (compiling))
  (tell "message" (words-of condition))
  (tell "type" (let ((*print-case* :upcase)) (princ-to-string (type-of condition))))
  (dolist (name (ignore-errors (calls)))
    (tell (if (and (symbolp name) (eq (symbol-package name) (find-package "COMMON-LISP")))
              "standard"
              "call")
          (let ((*print-case* :upcase)) (princ-to-string name))))
  (if (boundp '*end*) (throw *end* nil) (ext:quit 70)))

;;; ECL calls it where a listener would let its user look into an error that nothing handled, after
;;; the program's own `*debugger-hook*'.
(defun si::default-debugger (condition) (end-with condition))

(defun evaluate (form shown)
  "Evaluates FORM, and tells its values if they are SHOWN and it has any that say something."
  (let ((values (multiple-value-list (si::eval-with-env form nil)))
        (operator (and (consp form) (car form))))
    (when (and shown values (not (member operator *defining*)))
      ;; The second kind is not shown after something was printed.
      (tell (if (or (equal values '(nil)) (member operator *printing*)) "echo" "value")
            ;; One after the other, with a character between that no text has.
            (format nil (format nil "~~{~~a~~^~c~~}" (code-char 0)) (mapcar #'printed values))))))

(defun run-text (text shown-from)
  "Runs the forms of TEXT. The values of those that begin at SHOWN-FROM or later are told."
  (let ((stream (make-string-input-stream text)))
    (loop
      (let ((start (blank-end text (file-position stream))))
        (tell "form" (decimal start))
        (let ((form (let ((*reading* stream)) (read stream nil stream))))
          (when (eq form stream) (return))
          (evaluate form (and shown-from (>= start shown-from))))))))

;;; The site's own libraries (libraries.ts): files of ECL's folder, where `require' looks

;; Loading one says nothing.
(setf *load-verbose* nil)
(setf ext:*module-provider-functions*
      (append ext:*module-provider-functions*
              (list (lambda (name)
                      (error "There is no library ~a here~@[. There is ~{~a~^, ~}~]" name
                             (sort (mapcar #'pathname-name (directory "SYS:*.fasc")) #'string<))))))

(defmacro with-program ((&key (input "") arguments) &body body)
  "Runs BODY, of which an error that nothing handles is told and ends it. INPUT is the text it reads;
of nil the reader is asked."
  `(progn
     (setf *end* (list 'end)
           *arguments* ,arguments
           ext:*unprocessed-ecl-command-args* (cons "main.lisp" *arguments*)
           *standard-input* (if ,input
                                (make-string-input-stream ,input)
                                (make-instance 'asking))
           *terminal-io* (make-two-way-stream *standard-input* *standard-output*)
           *inputs* (list *standard-input* *terminal-io* *query-io* *debug-io*)
           *base* (si::ihs-top))
     (catch *end*
       (let ((*package* (find-package "COMMON-LISP-USER")) (*gensym-counter* 1)) ,@body)
       (tell "end" ""))))

(defun request (text)
  (let ((*package* (find-package "PLAYGROUND"))) (read-from-string text)))

(defun run (text)
  "(:parts ((part text shown-from)...) :input text-or-nil :arguments (text...))"
  (destructuring-bind (&key parts input arguments) (request text)
    (with-program (:input input :arguments arguments)
      (dolist (part parts)
        (tell "part" (first part))
        (run-text (second part) (third part))))))

;;; What a form means

(defun form-of (place)
  "The form of PLACE, (part start text), which is told."
  (destructuring-bind (part start text) place
    (tell "part" part)
    (tell "form" (decimal start))
    (read-from-string text)))

(defun define (places)
  "Evaluates the forms of PLACES that define something."
  (dolist (place places)
    (let ((form (form-of place)))
      (when (and (consp form)
                 (or (member (car form) *defining*) (eq (car form) 'eval-when)))
        (eval form)))))

(defun source (form)
  "FORM as text, laid out."
  (let ((*print-pretty* t) (*print-case* :downcase) (*print-right-margin* 80)
        (*print-length* nil) (*print-level* nil) (*print-circle* nil) (*print-escape* t)
        (*print-gensym* t) (*print-lines* nil))
    (prin1-to-string form)))

(defun expand (text)
  "(:definitions (place...) :form place): the form with its macro expanded, and again as long as
that gives a use of a macro that is not Common Lisp's own."
  (destructuring-bind (&key definitions form) (request text)
    (with-program ()
      (define definitions)
      (let ((form (form-of form)))
        (loop repeat 20 do
          (multiple-value-bind (expansion expanded) (macroexpand-1 form)
            (unless expanded (return))
            (tell "code" (source expansion))
            (when (equal expansion form) (return))
            (setf form expansion)
            (when (and (consp form)
                       (symbolp (car form))
                       (eq (symbol-package (car form)) (find-package "COMMON-LISP")))
              (return))))))))

(defun bytecode (text)
  "(:definitions (place...) :form place): the bytecode of the form, or of the function it defines."
  (destructuring-bind (&key definitions form) (request text)
    (with-program ()
      (define definitions)
      (let ((form (form-of form)))
        (tell "code"
              (with-output-to-string (*standard-output*)
                (if (and (consp form) (eq (car form) 'defun))
                    (progn (eval form) (disassemble (second form)))
                    (disassemble (list 'lambda '() form)))))))))

(defun build (name)
  "Loads a library from its source, so that all it needs to be compiled is there, and compiles it."
  (with-program ()
    (require name)
    (let ((file (format nil "SYS:~a.fasc" name)))
      (multiple-value-bind (made warned failed)
          (compile-file (format nil "SYS:~a.lisp" name) :output-file file)
        (declare (ignore warned))
        (when (or failed (null made)) (error "The compiler refuses it"))))))

;;; The editor: what the compiler says of a form that is not evaluated

(defvar *own-packages* (list-all-packages)
  "The packages that are there without a program.")

(defvar *own-symbols* '()
  "Those of the user's package that a library defines.")

(defvar *libraries* '()
  "The libraries that texts asked for. They stay.")

(defun user-symbols ()
  (let ((symbols '()))
    (do-symbols (symbol "COMMON-LISP-USER" symbols)
      (unless (eq (nth-value 1 (find-symbol (symbol-name symbol) "COMMON-LISP-USER")) :inherited)
        (push symbol symbols)))))

(defun library-of (form)
  "The library that FORM asks for, as in (require \"name\")."
  (when (and (consp form) (eq (car form) 'require) (consp (cdr form)) (null (cddr form)))
    (let ((name (second form)))
      (when (and (consp name) (eq (car name) 'quote)) (setf name (second name)))
      (and name (typep name '(or string symbol)) (string name)))))

(defun use-library (name)
  (unless (member name *libraries* :test #'string-equal)
    (let ((packages (list-all-packages)) (symbols (user-symbols)))
      (require name)
      (push name *libraries*)
      (setf *own-packages* (append (set-difference (list-all-packages) packages) *own-packages*)
            *own-symbols* (append (set-difference (user-symbols) symbols) *own-symbols*)))))

(defun forget ()
  "Takes back what earlier texts did to the packages."
  (let ((user (find-package "COMMON-LISP-USER"))
        (others (set-difference (list-all-packages) *own-packages*)))
    (dolist (package others)
      (dolist (user (package-used-by-list package)) (unuse-package package user)))
    (mapc #'delete-package others)
    (unuse-package (package-use-list user) user)
    (dolist (symbol (set-difference (user-symbols) *own-symbols*)) (unintern symbol user))
    (use-package "COMMON-LISP" user)))

(defun referred (function tell &optional (seen (list nil)))
  "Calls TELL with each global function that FUNCTION calls, and the number of its arguments; and
with each global variable it reads, and nil."
  (push function (cdr seen))
  (let ((constants (nth-value 2 (si:bc-split function)))
        (listing (with-output-to-string (*standard-output*) (disassemble function))))
    (flet ((name (text)
             ;; The listing leaves out the package.
             (let ((names (remove-if-not (lambda (constant)
                                           (and constant (symbolp constant)
                                                (string= text (symbol-name constant))))
                                         constants)))
               (or (find-if #'fboundp names) (and (plusp (length names)) (aref names 0))))))
      (with-input-from-string (lines listing)
        (loop for line = (read-line lines nil) while line do
          ;; `13 CALLG 1,HALF', `13 CALLG1 HALF' and `11 PUSHVS *X*', with tabs between.
          (let* ((at (or (search "CALLG" line) (search "VARS" line) (search "PUSHVS" line)))
                 (tab (and at (position #\Tab line :start at))))
            (when tab
              (let* ((count (and (char= (char line at) #\C) (digit-char-p (char line (1- tab)))))
                     (comma (and (not count) (char= (char line at) #\C)
                                 (position #\, line :start tab)))
                     (name (name (subseq line (1+ (or comma tab))))))
                (when name
                  (funcall tell name
                           (if comma
                               (parse-integer line :start (1+ tab) :end comma)
                               count)))))))))
    (loop for constant across constants
          when (and (compiled-function-p constant) (not (member constant (cdr seen))))
            do (referred constant tell seen))))

(defun accepts (name count)
  "Whether the function NAME takes COUNT arguments, as far as its lambda list is known."
  (multiple-value-bind (parameters known) (ext:function-lambda-list name)
    (or (not known)
        (let ((least 0) (most 0) (state nil))
          (dolist (parameter parameters)
            (cond ((eq parameter '&optional) (setf state :optional))
                  ((member parameter '(&rest &key &body)) (setf most nil) (return))
                  ((member parameter lambda-list-keywords) (return))
                  (t (unless state (incf least)) (incf most))))
          (and (>= count least) (or (null most) (<= count most)))))))

(defun runs (form)
  "Whether to compile FORM may run code that it holds, or needs a structure that is not there."
  (loop while (consp form)
        thereis (runs (pop form))
        finally (return (member form '(macrolet load-time-value ext:compiler-let ffi:c-inline
                                       :include)))))

(defvar *checking* (copy-readtable nil)
  "How the document is read: a structure `#S(...)' is nil, for its type is not defined here.")
(set-dispatch-macro-character #\# #\S
                              (lambda (stream character number)
                                (declare (ignore character number))
                                (read stream t nil t)
                                nil)
                              *checking*)

(defun check-form (start text whole)
  "Reads the form that begins at START; if WHOLE, compiles it and tells what it refers to."
  (tell "form" (decimal start))
  (let ((form (with-input-from-string (stream text)
                (let ((*reading* stream))
                  (handler-bind ((error (lambda (condition)
                                          (tell "at" (decimal (file-position stream)))
                                          (tell "unread" (words-of condition))
                                          (return-from check-form nil))))
                    ;; Of `#-ecl (print 1)' there is no form.
                    (read stream nil nil))))))
    (when (and (consp form)
               (member (car form) '(defpackage in-package)))
      (handler-case
          (eval (if (eq (car form) 'defpackage)
                    ;; ECL evaluates what these two hold.
                    (remove-if (lambda (option)
                                 (and (consp option) (member (car option) '(:documentation :lock))))
                               form)
                    form))
        (error (condition) (tell "error" (words-of condition))))
      (return-from check-form nil))
    (let ((library (library-of form)))
      (when library
        (handler-case (use-library library)
          (error (condition) (tell "error" (words-of condition))))
        (return-from check-form nil)))
    (when (and whole (not (runs form)))
      (let ((ext:*action-on-undefined-variable*
              (lambda (text variable)
                (declare (ignore text))
                (tell "variable" (symbol-name variable)))))
        (let ((function (handler-case
                            (handler-bind ((warning #'muffle-warning))
                              (si::eval-with-env (list 'function (list 'lambda '() form))))
                          (error (condition)
                            (tell "error" (words-of condition))
                            (return-from check-form nil)))))
          (referred function
                    (lambda (name count)
                      (cond ((null count)
                             (unless (or (boundp name) (si:specialp name))
                               (tell "variable" (symbol-name name))))
                            ((not (fboundp name)) (tell "function" (symbol-name name)))
                            ((not (accepts name count))
                             (tell "count" (format nil "~a ~a ~(~a~)" (symbol-name name) count
                                                   (ext:function-lambda-list name))))))))))))

(defun check (text)
  "((start text whole)...): what is wrong with each form. Only packages are evaluated, and the
libraries that the text asks for."
  (forget)
  (let ((*package* (find-package "COMMON-LISP-USER"))
        (*read-eval* nil)
        (*readtable* *checking*))
    (dolist (form (request text))
      (apply #'check-form form)))
  (tell "end" ""))
