;;; The driver of the Scheme package: the Scheme side of the two workers
;;; (languages/scheme/run.ts, lsp.ts). Chibi-Scheme loads it into an
;;; environment with (scheme small), (meta), (chibi ast) and (chibi), then the
;;; worker calls `pg-call` with one request string and gets one JSON string.
;;;
;;; A request is an operation character, then its text (one top-level form
;;; as the reader wrote it, or names, one per line):
;;;
;;;   i <text>  the text the program's standard input reads (before `r`)
;;;   v <list>  the arguments, as a list of strings written the Scheme way,
;;;             for `(command-line)` after `main.scm` (before `r`)
;;;   r         a fresh program environment
;;;   e <form>  evaluate the form in it, capturing what it writes
;;;             -> {"out", "err", "value"?, "error"?, "exit"?}
;;;   t <form>  the same with a form of the page's tests: how each test of
;;;             (chibi test) ends goes to the file /dev/pgtests, as `Report` of
;;;             languages/checks.ts reads it
;;;   s <form>  evaluate it silently (an import, a macro, a record type)
;;;             -> {} or {"error"}
;;;   a <form>  expand and analyse it without running it
;;;             -> {"unbound": [the global names it uses that nothing
;;;                defines]} or {"error"}
;;;   d <names> define each name as a placeholder, unless it is bound
;;;   x <form>  -> {"text"} the form with its macros expanded, or {"error"}
;;;
;;; Errors are caught with `try` (below), not with `guard`: an exception
;;; raised while the interpreter expands a macro, inside `eval` or `analyze`,
;;; would otherwise escape through the interpreter's C frames and resume the
;;; code after `eval` a second time.
;;;
;;; Each program environment is made by `mutable-environment`, so a program
;;; that defines a name of the standard libraries shadows it for that
;;; environment only. `import` and `exit` are the driver's own, and the
;;; files a program opens are the module's in-memory ones.

(import (srfi 18))

(define unspecified (if #f #f))
(define exit-tag (list 'exit))
(define program-env #f)

(define (program-exit . code)
  (raise (list exit-tag (if (pair? code) (car code) #t))))

;; What the program reads from its standard input, and `(command-line)`.
(define program-input (open-input-string ""))
(define program-arguments '("main.scm"))
(define (program-command-line) program-arguments)

;; The object that was raised, from the exception `thread-join!` raises again:
;; the interpreter wraps an object that is not an exception, in one with no
;; message.
(define (raised e)
  (if (and (exception? e) (not (exception-message e)))
      (exception-irritants e)
      e))

;; Runs `thunk` in a thread of its own and answers (#t . value), or (#f . the
;; object it raised). An exception ends the thread, and `thread-join!` raises
;; it again, here, where `guard` is safe. The interpreter notes the death of
;; the thread on the current error port (`dying-words`).
(define (try thunk)
  (let ((thread (make-thread thunk)))
    (thread-start! thread)
    (guard (e (#t (cons #f (raised e))))
      (cons #t (thread-join! thread)))))

(define dying-words "ERROR in child thread: ")

;; Where `words` are in `text` for the last time, or #f.
(define (last-index text words)
  (let ((m (string-length words)))
    (let loop ((i (- (string-length text) m)))
      (cond ((< i 0) #f)
            ((string=? (substring text i (+ i m)) words) i)
            (else (loop (- i 1)))))))

;; `text` without that note and what follows it.
(define (without-dying-words text)
  (let ((at (last-index text dying-words)))
    (if at (substring text 0 at) text)))

(define (exit-request? e)
  (and (pair? e) (eq? (car e) exit-tag)))

(define (new-program-env)
  (let ((env (mutable-environment '(scheme small))))
    (env-define! env 'exit program-exit)
    (env-define! env 'emergency-exit program-exit)
    (env-define! env 'command-line program-command-line)
    env))

;; `import` of a program: the interpreter's own `import` binds to the
;; environment of the evaluation, which is not the program's.
(define (import-form? x)
  (and (pair? x) (eq? (car x) 'import) (list? x)))

(define (import! env form)
  (for-each
   (lambda (set)
     (let ((resolved (resolve-import set)))
       (if (not (pair? resolved))
           (error "couldn't find module" set))
       (let ((module (load-module (car resolved))))
         (if (not module)
             (error "couldn't find module" set))
         (%import env (module-env module) (cdr resolved) #f))))
   (cdr form))
  (env-define! env 'exit program-exit)
  (env-define! env 'emergency-exit program-exit)
  (env-define! env 'command-line program-command-line))

(define (evaluate x env)
  (if (import-form? x)
      (begin (import! env x) unspecified)
      (eval x env)))

;;; Text

(define (written x)
  (let ((port (open-output-string)))
    (write x port)
    (get-output-string port)))

(define (ends-with-colon? s)
  (let ((n (string-length s)))
    (and (> n 0) (char=? (string-ref s (- n 1)) #\:))))

(define (join strings separator)
  (if (null? strings)
      ""
      (let loop ((rest (cdr strings)) (result (car strings)))
        (if (null? rest)
            result
            (loop (cdr rest) (string-append result separator (car rest)))))))

;; What the exception says, as the interpreter's own messages do: the message,
;; then its irritants as `write` shows them.
(define (describe e)
  (cond
   ((error-object? e)
    (let* ((message (error-object-message e))
           (text (if (string? message) message (written message)))
           (irritants (error-object-irritants e)))
      (if (null? irritants)
          text
          (string-append text (if (ends-with-colon? text) " " ": ")
                         (join (map written irritants) " ")))))
   (else (string-append "uncaught exception: " (written e)))))

;;; JSON

;; `json-string`, a string as JSON, is playground.c's: a loop over the characters here takes
;; seconds a megabyte, and a program may print many.

;; fields: a list of (name . json-text)
(define (json-object fields)
  (string-append
   "{"
   (join (map (lambda (field)
                (string-append (json-string (car field)) ":" (cdr field)))
              fields)
         ",")
   "}"))

(define (error-answer message)
  (json-object (list (cons "error" (json-string message)))))

;;; Reading

(define (read-form text)
  (read (open-input-string text)))

;;; Operations

;; Runs `thunk`; its answer is {} or {"error"}.
(define (quietly thunk)
  (let ((r (try (lambda ()
                  (parameterize ((current-output-port (open-output-string))
                                 (current-error-port (open-output-string)))
                    (thunk))))))
    (if (or (car r) (exit-request? (cdr r)))
        "{}"
        (error-answer (describe (cdr r))))))

;; `evaluate` is the procedure above, or the one for a form of the tests.
(define (run-form text evaluate)
  (let* ((out (open-output-string))
         (err (open-output-string))
         (r (try (lambda ()
                   (parameterize ((current-output-port out)
                                  (current-error-port err)
                                  (current-input-port program-input))
                     (evaluate (read-form text) program-env)))))
         (ok (car r))
         (e (cdr r))
         (exit? (and (not ok) (exit-request? e)))
         (value (and ok (not (eq? e unspecified)) (written e))))
    (json-object
     (append
      (list (cons "out" (json-string (get-output-string out)))
            (cons "err" (json-string (let ((text (get-output-string err)))
                                       (if ok text (without-dying-words text))))))
      (if value (list (cons "value" (json-string value))) '())
      (if (or ok exit?)
          '()
          (list (cons "error" (json-string (describe e)))))
      (if exit?
          (list (cons "exit"
                      (let ((code (cadr e)))
                        (cond ((eq? code #t) "0")
                              ((eq? code #f) "1")
                              ((integer? code) (number->string code))
                              (else "0")))))
          '())))))

;;; A page's tests, by (chibi test)

(define tests-env #f)
(define tests-report #f)

;; Loaded with the first form: the parameters of (chibi test) are the tests' own.
(define (load-tests!)
  (set! tests-env (module-env (load-module '(chibi test))))
  (set! tests-report (open-output-file "/dev/pgtests")))

(define (evaluate-test x env)
  (if (not tests-env) (load-tests!))
  (parameterize (((eval 'current-test-reporter tests-env) test-ended)
                 ((eval 'current-test-group-reporter tests-env) group-ended))
    (evaluate x env)))

(define (report! event text)
  (write-string event tests-report)
  (write-char #\space tests-report)
  (string-for-each
   (lambda (c)
     (case c
       ((#\newline) (write-string "\\n" tests-report))
       ((#\\) (write-string "\\\\" tests-report))
       (else (write-char c tests-report))))
   text)
  (newline tests-report)
  (flush-output-port tests-report))

;; The name of a test after those of the groups it is in.
(define (in-groups name)
  (let loop ((group ((eval 'current-test-group tests-env))) (names (list name)))
    (if group
        (loop (cdr (assq 'parent (cdr group)))
              (if (equal? (car group) "") names (cons (car group) names)))
        (join names " › "))))

;; What (chibi test) calls as each test begins and ends, with all it knows of it.
(define (test-ended status info)
  (case status
    ((BEGIN)
     (let ((name (field info 'name)))
       (report! "begin"
                (in-groups (cond ((not name) (source info))
                                 ((string? name) name)
                                 (else (written name)))))))
    ((PASS) (report! "ok" ""))
    ((SKIP) (report! "skip" ""))
    (else (report! "failed" (failure info)))))

(define (field info name)
  (let ((found (assq name info)))
    (and found (cdr found))))

;; The text of what is tested, as (chibi test) shows it: on one line, cut where it is long.
(define (source info)
  ((eval 'test-get-name! tests-env) (list (assq 'source info))))

;; Why a test failed. The two values of a comparison are told apart from it.
(define (failure info)
  (let ((e (field info 'exception)))
    (cond
     ((exit-request? e)
      (string-append "the program ended here: " (written (cons 'exit (cdr e)))))
     ((and e (field info 'expect-error))
      (string-append "the error should satisfy " (written (field info 'error-type-test-expr))
                     ", got " (describe e)))
     (e (describe e))
     ((field info 'assertion) (string-append "assertion failed: " (source info)))
     ((field info 'expect-error)
      (compared "an error" (field info 'result)))
     (else (compared (written (field info 'expected)) (field info 'result))))))

(define (compared expected got)
  (report! "expected" expected)
  (report! "got" (written got))
  "")

;; Called at the start of a group with its parent, and at its end alone. An error between its
;; tests ends a group: (chibi test) notes it there, and prints it.
(define group-error "error in group outside of tests\n")
(define (group-ended group . parent)
  (if (and (null? parent) (field (cdr group) 'ERROR))
      (let* ((text (get-output-string (current-error-port)))
             (at (last-index text group-error)))
        (report! "begin" (car group))
        (report! "failed"
                 (if at
                     (string-append "an error outside of a test: "
                                    (substring text (+ at (string-length group-error))
                                               (string-length text)))
                     "an error outside of a test")))))

(define (declare-names text)
  (for-each
   (lambda (name)
     (let ((symbol (string->symbol name)))
       (if (not (env-cell program-env symbol))
           (env-define! program-env symbol #f))))
   (split-lines text))
  "{}")

;; The cell of a name that analysis met and nothing defines holds a value of
;; its own, which a variable cannot hold (the name would read as unbound), so
;; the driver keeps a cell that has it.
(define undefined-cell
  (let ((env (mutable-environment '(scheme small))))
    (analyze '(pg-sentinel) env)
    (env-cell env 'pg-sentinel)))

;; The names of the global variables an analysed form refers to that nothing
;; defines, once each, in order of appearance. The analysed form is a tree of
;; nodes (lambda, conditional, assignment, reference, sequence, literal) and
;; calls, which are lists; a reference to a local variable has the lambda that
;; binds it in its cell, a global's has the binding.
(define (unbound-names ast)
  (let ((found '()))
    (define (walk x)
      (cond
       ((lambda? x) (walk (lambda-body x)))
       ((cnd? x) (walk (cnd-test x)) (walk (cnd-pass x)) (walk (cnd-fail x)))
       ((set? x) (walk (set-var x)) (walk (set-value x)))
       ((ref? x)
        (let ((cell (ref-cell x)))
          (if (and (pair? cell)
                   (eq? (cdr cell) (cdr undefined-cell))
                   (not (memq (ref-name x) found)))
              (set! found (cons (ref-name x) found)))))
       ((seq? x) (for-each walk (seq-ls x)))
       ((pair? x) (for-each walk x))))
    (walk ast)
    (reverse found)))

(define (analyse-form text)
  (let ((r (try (lambda () (unbound-names (analyze (read-form text) program-env))))))
    (if (car r)
        (json-object
         (list (cons "unbound"
                     (string-append
                      "["
                      (join (map (lambda (name) (json-string (symbol->string name)))
                                 (cdr r))
                            ",")
                      "]"))))
        (error-answer (describe (cdr r))))))

(define (split-lines text)
  (let loop ((chars (string->list text)) (line '()) (lines '()))
    (cond
     ((null? chars)
      (reverse (if (null? line) lines (cons (list->string (reverse line)) lines))))
     ((char=? (car chars) #\newline)
      (loop (cdr chars) '()
            (if (null? line) lines (cons (list->string (reverse line)) lines))))
     (else (loop (cdr chars) (cons (car chars) line) lines)))))

;;; Printing a form over several lines

;; A list that does not fit breaks after its operator's first operand for the
;; forms with a body (`lambda`, `define`, ...: the body is indented by two),
;; and under that operand for a call. A list headed by a list breaks under its
;; head.
(define (pretty x width)
  (let ((out (open-output-string)))
    (define (newline-at column)
      (write-char #\newline out)
      (write-string (make-string column #\space) out))
    (let print ((x x) (column 0))
      (let ((flat (written x)))
        (cond
         ((or (not (list? x)) (null? x)
              (<= (+ column (string-length flat)) width))
          (write-string flat out))
         ((not (symbol? (car x)))
          (write-char #\( out)
          (print (car x) (+ column 1))
          (for-each (lambda (child)
                      (newline-at (+ column 1))
                      (print child (+ column 1)))
                    (cdr x))
          (write-char #\) out))
         (else
          (let* ((head (symbol->string (car x)))
                 (body? (memq (car x) '(lambda define set! let let* letrec
                                        letrec* begin if cond case do
                                        define-record-type guard)))
                 (open (+ column 1 (string-length head) 1)))
            (write-char #\( out)
            (write-string head out)
            (cond
             ((null? (cdr x)))
             (body?
              (write-char #\space out)
              (print (cadr x) open)
              (for-each (lambda (child)
                          (newline-at (+ column 2))
                          (print child (+ column 2)))
                        (cddr x)))
             (else
              (write-char #\space out)
              (print (cadr x) open)
              (for-each (lambda (child)
                          (newline-at open)
                          (print child open))
                        (cddr x))))
            (write-char #\) out))))))
    (get-output-string out)))

;; The analysed form, back as an expression: every macro expanded, in the
;; interpreter's core forms (`let` is a `lambda` applied). A top-level
;; `define` analyses to the `set!` that binds it, which is shown as written.
(define (expand-form text)
  (let ((r (try (lambda ()
                  (let* ((form (read-form text))
                         (core (ast->sexp (analyze form program-env))))
                    (if (and (pair? form) (eq? (car form) 'define)
                             (pair? core) (eq? (car core) 'set!))
                        (cons 'define (cdr core))
                        core))))))
    (if (car r)
        (json-object (list (cons "text" (json-string (pretty (cdr r) 72)))))
        (error-answer (describe (cdr r))))))

(define (pg-call request)
  (let ((op (string-ref request 0))
        (text (substring request 1 (string-length request))))
    (guard (e (#t (error-answer (describe e))))
      (case op
        ((#\i) (set! program-input (open-input-string text)) "{}")
        ((#\v) (set! program-arguments (cons "main.scm" (read-form text))) "{}")
        ((#\r) (set! program-env (new-program-env)) "{}")
        ((#\e) (run-form text evaluate))
        ((#\t) (run-form text evaluate-test))
        ((#\s) (quietly (lambda () (evaluate (read-form text) program-env))))
        ((#\a) (analyse-form text))
        ((#\d) (declare-names text))
        ((#\x) (expand-form text))
        (else (error-answer "unknown request"))))))

(set! program-env (new-program-env))
