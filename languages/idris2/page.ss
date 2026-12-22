;;; What the workers call in Chez Scheme (./chez.ts, by name, each with one string). Compiled when
;;; the package is built, and loaded first.

(define page-error (foreign-procedure "page_error" (string) void))
(define page-crash (foreign-procedure "page_crash" (string) void))
(define page-cannot (foreign-procedure "page_cannot" (string) void))
(define page-exit (foreign-procedure "page_exit" (int) void))

;; Calls a procedure; an error of Scheme goes to the page and does not return.
(define (page-guarded thunk)
  (call/cc
    (lambda (done)
      (with-exception-handler
        (lambda (condition)
          (unless (warning? condition)
            (let ([text (call-with-string-output-port (lambda (port) (display-condition condition port)))])
              (flush-output-port (console-output-port))
              (page-error text)
              (done #f))))
        thunk))))

;;; The compiler, a program of Idris (server/Playground.idr).

;; Its `serve` binds `idris2-message`; it answers with `idris2-reply`.
(define idris2-reply (foreign-procedure "page_reply" (string) void))

(define (page-serve path)
  (page-guarded
    (lambda ()
      (load path)
      (collect-request-handler collect))))

(define (page-message text)
  (page-guarded (lambda () ((top-level-value 'idris2-message) text))))

;;; The reader's program, as Idris wrote it.

(exit-handler
  (case-lambda
    [() (page-exit 0)]
    [(status . _) (page-exit (if (fixnum? status) status 1))]))

(define (page-fork . _) (page-cannot "starts a thread"))
;; There is one thread, so none to wait for either.
(define (page-wait . _) (page-cannot "waits for another thread"))

(define page-arguments '())
(define (page-argument text)
  (set! page-arguments (append page-arguments (list text))))

;; `blodwen-error-quit` is what Idris's own Scheme calls at a crash: it prints the reason to the
;; standard output and exits. Here the page gets the reason.
(define (page-form form)
  (define crash 0)
  (define (own definition)
    (if (and (pair? definition) (eq? (car definition) 'define) (eq? (cadr definition) 'blodwen-error-quit))
        (begin (set! crash (+ crash 1)) '(define blodwen-error-quit page-crash))
        definition))
  (if (and (pair? form) (eq? (car form) 'let) (null? (cadr form)))
      (let ([body (map own (cddr form))])
        (unless (= crash 1) (error 'page "Idris's support has another form"))
        `(let ()
           (define fork-thread page-fork)
           (define condition-wait page-wait)
           ,@body))
      form))

(define (page-run path)
  (page-guarded
    (lambda ()
      (define port (open-input-file path))
      ;; The open file stays: the program finds no file it has not made.
      (delete-file path)
      (command-line page-arguments)
      ;; The first line names an interpreter for a shell.
      (get-line port)
      (parameterize ([optimize-level 3] [enable-error-source-expression #f])
        (let loop ([form (read port)])
          (unless (eof-object? form)
            (compile (page-form form))
            (loop (read port)))))
      (flush-output-port (console-output-port)))))
