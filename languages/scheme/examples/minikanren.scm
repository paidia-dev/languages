; miniKanren, a small language for relational programming. A relation has no inputs or outputs:
; ask for whichever part is not known. This is faster-miniKanren.
(import (scheme base) (faster-minikanren))

; An interpreter of a small Scheme, as a relation between an expression and its value.
(defrel (evalo expr val)
  (eval-expro expr '() val))

(defrel (eval-expro expr env val)
  (conde
    ((== `(quote ,val) expr)
     (absento 'closure val)
     (not-in-envo 'quote env))
    ((fresh (a*)
       (== `(list . ,a*) expr)
       (not-in-envo 'list env)
       (eval-listo a* env val)))
    ((fresh (f a x body env^ arg)
       (== `(,f ,a) expr)
       (eval-expro f env `(closure ,x ,body ,env^))
       (eval-expro a env arg)
       (eval-expro body `((,x . ,arg) . ,env^) val)))
    ((fresh (x body)
       (== `(lambda (,x) ,body) expr)
       (symbolo x)
       (not-in-envo 'lambda env)
       (== `(closure ,x ,body ,env) val)))
    ((symbolo expr) (lookupo expr env val))))

(defrel (eval-listo a* env val)
  (conde
    ((== '() a*) (== '() val))
    ((fresh (a d v-a v-d)
       (== `(,a . ,d) a*)
       (== `(,v-a . ,v-d) val)
       (eval-expro a env v-a)
       (eval-listo d env v-d)))))

(defrel (lookupo x env val)
  (fresh (y v rest)
    (== `((,y . ,v) . ,rest) env)
    (conde
      ((== x y) (== v val))
      ((=/= x y) (lookupo x rest val)))))

(defrel (not-in-envo x env)
  (conde
    ((== '() env))
    ((fresh (y v rest)
       (== `((,y . ,v) . ,rest) env)
       (=/= x y)
       (not-in-envo x rest)))))

(run* (q) (evalo '((lambda (x) (list x x)) 'cat) q))
(run 1 (q) (evalo q q))
