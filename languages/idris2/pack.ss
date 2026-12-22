;;; Compiles for WebAssembly what runs on Chez Scheme there (modules/languages/_idris2/chez.nix),
;;; on the build machine:
;;;
;;;   scheme --script pack.ss <chez> <page.ss> <program.ss> <hot> <out>
;;;
;;; `<chez>` is Chez Scheme's source, built for its portable bytecode (`tpb32l`); `<program.ss>` is
;;; what Idris's Chez backend wrote of the compiler (server/Playground.idr); `<hot>` names the parts
;;; that take most of the time (./hot.txt). In `<out>`:
;;;
;;;   petite.boot, scheme.boot   Chez's library, and its compiler
;;;   page.so, server.so         ./page.ss, and the Idris compiler
;;;   chunks/                    the hot parts as C, which Chez's own tool (`pbchunk-convert-file`)
;;;                              writes of their bytecode; the bytecode refers to it
;;;
;;; The tool converts whole object files, and Idris writes its whole program as one form. So the
;;; program is taken apart here: the functions of the hot modules stay one form, in which they call
;;; each other directly, and all other definitions become global ones.

(define-values (chez page program hot-parts out) (apply values (command-line-arguments)))
(define objects (string-append chez "/xc-tpb32l/s/"))
(load (string-append objects "xpatch"))
(fasl-compressed #f)

(define (path . parts) (apply string-append parts))

(define (lines file)
  (call-with-input-file file
    (lambda (port)
      (let loop ([all '()])
        (let ([line (get-line port)])
          (if (eof-object? line) (reverse all) (loop (cons line all))))))))

;; `idris Core.TTC` and `chez prims`: the names after a word.
(define (hot-names word)
  (define start (path word " "))
  (define n (string-length start))
  (define (named? line) (and (> (string-length line) n) (string=? (substring line 0 n) start)))
  (map (lambda (line) (substring line n (string-length line))) (filter named? (lines hot-parts))))

(define-syntax quietly
  (syntax-rules ()
    [(_ body ...)
     (parameterize ([optimize-level 3] [compile-file-message #f] [generate-inspector-information #f]
                    [generate-procedure-source-information #f] [enable-error-source-expression #f])
       body ...)]))

;;; Chunks: each object file that is converted continues the numbers of the one before.

(define chunks 0)
(define registers '())
;; Of one file many, for `emcc' to work on side by side.
(define (convert! in out name files)
  (define names (map (lambda (i) (format "~a_~a" name i)) (iota files)))
  (set! registers (append registers names))
  (set! chunks
    (pbchunk-convert-file in out
      (map (lambda (name) (path (path-directory) name ".c")) names)
      (map (lambda (name) (path "register_" name)) names)
      chunks)))
(define (path-directory) (path out "/chunks/"))

(define (strip in out . keep)
  (strip-fasl-file in out
    (if (memq 'macros keep)
        (fasl-strip-options inspector-source source-annotations profile-source)
        (fasl-strip-options inspector-source source-annotations profile-source compile-time-information))))

(define temporary (path out "/temporary"))
(define converted (path out "/converted"))
(for-each (lambda (directory) (mkdir directory)) (list out (path-directory)))

(define (append-files! out files)
  (define port (open-file-output-port out))
  (for-each
    (lambda (file)
      (let ([bytes (call-with-port (open-file-input-port file) get-bytevector-all)])
        (put-bytevector port bytes)))
    files)
  (close-port port))

;;; The Idris compiler.

(define body
  (let ([forms (call-with-input-file program
                 (lambda (port)
                   ;; The first line names an interpreter for a shell.
                   (get-line port)
                   (let loop ([all '()])
                     (let ([form (read port)])
                       (if (eof-object? form) all (loop (cons form all)))))))])
    ;; `(let () <definition> ... <main>)`, after an `import` and what loads the C library.
    (cddr (car forms))))

;; `CoreC-45TTC-foo` is the function `foo` of `Core.TTC`: the module ends at the first `-` that is
;; not part of a character's code, `C-45`.
(define (module-of name)
  (define text (symbol->string name))
  (define end (string-length text))
  (define (code? i)
    (and (> i 0) (char=? (string-ref text (- i 1)) #\C)
         (< (+ i 1) end) (char<=? #\0 (string-ref text (+ i 1)) #\9)))
  (let loop ([i 0])
    (cond [(= i end) #f]
          [(and (char=? (string-ref text i) #\-) (not (code? i))) (substring text 0 i)]
          [else (loop (+ i 1))])))

(define (idris-function? form)
  (and (pair? form) (eq? (car form) 'define) (symbol? (cadr form))
       (pair? (caddr form)) (eq? (car (caddr form)) 'lambda)
       (let ([module (module-of (cadr form))])
         (and module (> (string-length module) 0) (char-upper-case? (string-ref module 0))))))

;; The hot modules, as `module-of` gives them: Idris writes `CoreC-45TTC`.
(define hot-modules
  (map (lambda (name)
         (apply path (map (lambda (c) (if (char=? c #\.) "C-45" (string c))) (string->list name))))
       (hot-names "idris")))
(define (hot? name) (member (module-of name) hot-modules))

;; The backend's own functions, before the first of Idris's; the chosen ones; the others; and what
;; is evaluated once, in its order: constants, then `main`.
(define support '())
(define hot '())
(define cold '())
(define once '())
(for-each
  (lambda (form)
    (cond [(idris-function? form)
           (if (hot? (cadr form)) (set! hot (cons form hot)) (set! cold (cons form cold)))]
          ;; ./page.ss sets it.
          [(and (pair? form) (eq? (car form) 'collect-request-handler)) (void)]
          [(and (null? hot) (null? cold)) (set! support (cons form support))]
          [else (set! once (cons form once))]))
  body)
(for-each
  (lambda (part) (when (null? (cdr part)) (error 'pack "nothing here" (car part))))
  (list (cons 'support support) (cons 'hot hot) (cons 'cold cold) (cons 'once once)))

(let ([found (map (lambda (definition) (module-of (cadr definition))) hot)])
  (for-each
    (lambda (module) (unless (member module found) (error 'pack "Idris has no such module" module)))
    hot-modules))

(define used (make-eq-hashtable))
(let use ([form (list cold once)])
  (cond [(symbol? form) (hashtable-set! used form #t)]
        [(pair? form) (use (car form)) (use (cdr form))]
        [(vector? form) (vector-for-each use form)]))

(define (name-of definition)
  (and (pair? definition) (eq? (car definition) 'define)
       (if (pair? (cadr definition)) (caadr definition) (cadr definition))))
(define unit (append (reverse support) (reverse hot)))
(define global (filter (lambda (name) (and name (hashtable-ref used name #f))) (map name-of unit)))

(quietly
  (compile-to-file
    `((let ()
        ,@unit
        ,@(map (lambda (name) `(set-top-level-value! ',name ,name)) global)
        (void)))
    temporary))
(strip temporary (path temporary "-hot"))
(convert! (path temporary "-hot") converted "idris" 16)
(quietly (compile-to-file (append (reverse cold) (reverse once)) temporary))
(strip temporary (path temporary "-cold"))
(append-files! (path out "/server.so") (list converted (path temporary "-cold")))
(printf "Idris: ~a functions as C, ~a as bytecode, ~a chunks\n" (length unit) (length cold) chunks)

;;; Chez's library: its object files in the order its own build gives them, without the line editor
;;; of its prompt (`expeditor`), which nothing here starts.

(define base
  (call-with-input-file (path chez "/s/build.zuo")
    (lambda (port)
      ;; The first line names the language.
      (get-line port)
      (let loop ()
        (let ([form (read port)])
          (if (and (pair? form) (eq? (car form) 'define) (eq? (cadr form) 'base-src-names))
              (remove "expeditor" (map path-root (cdr (caddr form))))
              (loop)))))))
(define hot-pieces (hot-names "chez"))
(for-each
  (lambda (name) (unless (member name base) (error 'pack "Chez has no such part" name)))
  hot-pieces)
(define pieces
  (map (lambda (name)
         (define piece (path out "/piece-" name))
         (strip (path objects name ".tpb32l") temporary 'macros)
         (if (member name hot-pieces)
             (convert! temporary piece (path "chez_" name) 1)
             (append-files! piece (list temporary)))
         piece)
       base))
(apply #%$make-boot-file (path out "/petite.boot") 'tpb32l '() pieces)
(strip (path chez "/boot/tpb32l/scheme.boot") (path out "/scheme.boot") 'macros)
(printf "Chez: ~a chunks with ~a parts of its library\n" chunks (length hot-pieces))

(quietly (compile-file page temporary))
(strip temporary (path out "/page.so"))

(call-with-output-file (path (path-directory) "register.c")
  (lambda (port)
    (for-each (lambda (name) (fprintf port "void register_~a(void);\n" name)) registers)
    (fprintf port "void pbchunk_register(void) {\n")
    ;; The last first: it knows how many there are.
    (for-each (lambda (name) (fprintf port "  register_~a();\n" name)) (reverse registers))
    (fprintf port "}\n")))

(for-each delete-file (append (list temporary converted (path temporary "-hot") (path temporary "-cold")) pieces))
