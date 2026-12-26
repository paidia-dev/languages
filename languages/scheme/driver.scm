;;; The driver of the Scheme package: the Scheme side of the two workers
;;; (languages/scheme/run.ts, lsp.ts). Chibi-Scheme loads it into an
;;; environment with (scheme small), (meta), (chibi ast) and (chibi).
;;;
;;; A form of a program is evaluated by playground.c (`pg_eval`), as Chibi's own
;;; `load` does, and what it writes goes to the worker as it is written. The
;;; answer is a JSON string, by `ended` or `failed` below:
;;;
;;;   {"values": [each value the form has, as `write` shows it]}
;;;   {"error", "calls": [{"name", "line"}]}  the calls that led there, the
;;;                                           innermost first
;;;
;;; For everything else the worker calls `pg-call` with one request string and
;;; gets one JSON string. A request is an operation character, then its text
;;; (one top-level form as the reader wrote it, or names, one per line):
;;;
;;;   i <text>  the text the program's standard input reads
;;;   v <list>  the arguments, as a list of strings written the Scheme way,
;;;             for `(command-line)` after `main.scm`
;;;   r <form>  a fresh program environment: for a program that begins with an
;;;             import, `form`, with `import` and `cond-expand` alone, as
;;;             Chibi has it for a file; for one without, with (scheme small)
;;;   m         forms of the page's tests follow. They have (scheme small) also where the
;;;             program imported less, beside all that the program has: how each test of (chibi
;;;             test) ends goes to the file /dev/pgtests, as `Report` of
;;;             languages/checks.ts reads it, and `(exit)` raises
;;;   a <form>  expand and analyse it without running it
;;;             -> {"unbound": [the global names it uses that nothing
;;;                defines]} or {"error"}
;;;   d <names> define each name as a placeholder, unless it is bound
;;;   x <form>  -> {"text"} the form with its macros expanded, or {"error"}
;;;
;;; The errors of these are caught with `try` (below), not with `guard`: an
;;; exception raised while the interpreter expands a macro, inside `eval` or
;;; `analyze`, would otherwise escape through the interpreter's C frames and
;;; resume the code after `eval` a second time.
;;;
;;; A program that defines a name of the standard libraries shadows it for its
;;; own environment only. The files a program opens are the module's in-memory
;;; ones.

(import (only (srfi 1) filter remove) (srfi 18))

(define unspecified (if #f #f))
(define program-env #f)

;; The object that was raised: the interpreter wraps one that is not an
;; exception, and what `raise-continuable` is given, in an exception.
(define (raised e)
  (if (and (exception? e)
           (or (not (exception-message e)) (eq? (exception-kind e) 'continuable)))
      (exception-irritants e)
      e))

;; Runs `thunk` in a thread of its own and answers (#t . value), or (#f . the
;; object it raised). An exception ends the thread, and `thread-join!` raises
;; it again, here, where `guard` is safe. The interpreter notes the death of
;; the thread on the current error port, which `thunk` gives as a string.
(define (try thunk)
  (let ((thread (make-thread thunk)))
    (thread-start! thread)
    (guard (e (#t (cons #f (raised e))))
      (cons #t (thread-join! thread)))))

;; `form`: the import that the program begins with, or an empty text.
(define (new-program-env form)
  (if (string=? form "")
      (mutable-environment '(scheme small) '(only (chibi) import))
      (mutable-environment '(only (chibi) import cond-expand))))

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

(define (json-list json items)
  (string-append "[" (join (map json items) ",") "]"))

(define (error-answer message)
  (json-object (list (cons "error" (json-string message)))))

;;; Reading

(define (read-form text)
  (read (open-input-string text)))

;;; Operations

;; The answer to a form of the program that has the value `x`.
(define (ended x)
  (call-with-values (lambda () x)
    (lambda values
      (json-object
       (list (cons "values"
                   (json-list json-string
                              (map written
                                   (remove (lambda (v) (eq? v unspecified)) values)))))))))

;; The answer to a form that raised `e`, in `procedure` if that is one, after
;; the calls `trace`: each a procedure and the place that it was at.
(define (failed e procedure trace)
  (let ((why (raised e)))
    (if (exit-request? why)
        (json-object (list (cons "exit" (written (cadr why)))))
        (json-object
         (list (cons "error" (json-string (describe why)))
               (cons "calls"
                     (json-list json-call
                                (filter in-program?
                                        (cons (cons procedure (exception-source e))
                                              (if (list? trace) trace '()))))))))))

;; Whether a call has a line in the program, not in one of Chibi's libraries.
(define (in-program? call)
  (let ((place (cdr call)))
    (and (pair? place) (equal? (car place) "main.scm") (integer? (cdr place)))))

(define (json-call call)
  (let ((name (and (procedure? (car call)) (procedure-name (car call)))))
    (json-object
     (append
      (if (symbol? name) (list (cons "name" (json-string (symbol->string name)))) '())
      (list (cons "line" (number->string (cddr call))))))))

;;; A page's tests, by (chibi test)

(define tests-env #f)
(define tests-report #f)
(define tests-errors #f)

(define exit-tag (list 'exit))

(define (exit-request? e)
  (and (pair? e) (eq? (car e) exit-tag)))

;; In a page's tests `(exit)` ends one test, not all.
(define (raise-exit . code)
  (raise (list exit-tag
               (let ((code (if (pair? code) (car code) #t)))
                 (cond ((integer? code) code) (code 0) (else 1))))))

;; Gives the program's environment each name of (scheme small) that it lacks. What the program
;; defined or imported stays, and a name that its code used in vain stays undefined there.
(define (complete-program-env!)
  (let ((small '(scheme small)))
    (%import program-env
             (module-env (load-module small))
             (remove (lambda (id) (bound? (if (pair? id) (car id) id)))
                     (module-exports (find-module small)))
             #t)))

(define (bound? name)
  (let ((cell (env-cell program-env name)))
    (and cell (not (eq? (cdr cell) (cdr undefined-cell))))))

(define (load-tests!)
  (complete-program-env!)
  (set! tests-env (module-env (load-module '(chibi test))))
  (set! tests-report (open-output-file "/dev/pgtests"))
  (set! tests-errors (open-output-string))
  (current-error-port tests-errors)
  ((eval 'current-test-reporter tests-env) test-ended)
  ((eval 'current-test-group-reporter tests-env) group-ended)
  (let ((process (module-env (load-module '(chibi process)))))
    (env-define! process 'exit raise-exit)
    (env-define! process 'emergency-exit raise-exit))
  "{}")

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

;; Where `words` are in `text` for the last time, or #f.
(define (last-index text words)
  (let ((m (string-length words)))
    (let loop ((i (- (string-length text) m)))
      (cond ((< i 0) #f)
            ((string=? (substring text i (+ i m)) words) i)
            (else (loop (- i 1)))))))

;; Called at the start of a group with its parent, and at its end alone. An error between its
;; tests ends a group: (chibi test) notes it there, and prints it.
(define group-error "error in group outside of tests\n")
(define (group-ended group . parent)
  (if (and (null? parent) (field (cdr group) 'ERROR))
      (let* ((text (get-output-string tests-errors))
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
                     (json-list (lambda (name) (json-string (symbol->string name)))
                                (cdr r)))))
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
        ((#\i) (current-input-port (open-input-string text)) "{}")
        ((#\v) (command-line (cons "main.scm" (read-form text))) "{}")
        ((#\r) (use-program-env! (new-program-env text)) "{}")
        ((#\m) (load-tests!))
        ((#\a) (analyse-form text))
        ((#\d) (declare-names text))
        ((#\x) (expand-form text))
        (else (error-answer "unknown request"))))))

(define (use-program-env! env)
  (set! program-env env)
  (pg-program! env))

(command-line '("main.scm"))
(current-input-port (open-input-string ""))
(use-program-env! (new-program-env ""))
