;;; The names of R6RS and Chez Scheme that faster-miniKanren uses and R7RS lacks, as far as it uses
;;; them (faster-minikanren.sld).

(define (fxsra n k) (fxsll n (- k)))

(define exists any)
(define ormap any)
(define andmap every)

(define (list-sort less? list) (sort list less?))

;; R6RS's records, of which only immutable ones named by a symbol are needed:
;; (define-record-type data (fields idx val)) makes `make-data', `data?', `data-idx', `data-val'.
(define-syntax define-record-type
  (er-macro-transformer
   (lambda (form rename compare)
     (let* ((type (cadr form))
            (fields (cdr (car (cddr form))))
            (join (lambda strings (string->symbol (apply string-append strings))))
            (name (symbol->string type)))
       `(,(rename 'define-record) ,type
         (,(join "make-" name) ,@fields)
         ,(join name "?")
         ,@(map (lambda (field) (list field (join name "-" (symbol->string field)))) fields))))))

;; (format #f text object ...), with `~s' alone.
(define (format port text . objects)
  (let ((out (open-output-string)))
    (let loop ((chars (string->list text)) (objects objects))
      (cond ((null? chars) (get-output-string out))
            ((and (char=? (car chars) #\~) (pair? (cdr chars)) (pair? objects))
             (write (car objects) out)
             (loop (cddr chars) (cdr objects)))
            (else (write-char (car chars) out)
                  (loop (cdr chars) objects))))))
