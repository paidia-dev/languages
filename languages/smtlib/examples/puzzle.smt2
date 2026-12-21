; Each letter is a digit, different letters are different digits,
; and no number starts with 0:
;
;     S E N D
;   + M O R E
;   ---------
;   M O N E Y
(set-logic QF_LIA)
(declare-const S Int) (declare-const E Int) (declare-const N Int)
(declare-const D Int) (declare-const M Int) (declare-const O Int)
(declare-const R Int) (declare-const Y Int)

(define-fun digit ((x Int)) Bool (<= 0 x 9))
(assert (and (digit S) (digit E) (digit N) (digit D)
             (digit M) (digit O) (digit R) (digit Y)))
(assert (distinct S E N D M O R Y))
(assert (and (> S 0) (> M 0)))

(define-fun send () Int (+ (* 1000 S) (* 100 E) (* 10 N) D))
(define-fun more () Int (+ (* 1000 M) (* 100 O) (* 10 R) E))
(define-fun money () Int (+ (* 10000 M) (* 1000 O) (* 100 N) (* 10 E) Y))
(assert (= (+ send more) money))

(echo "Is there a solution?")
(check-sat)
(get-value (send more money))

; A second solution would differ in some digit.
(echo "Is there another?")
(assert (not (and (= S 9) (= E 5) (= N 6) (= D 7)
                  (= M 1) (= O 0) (= R 8) (= Y 2))))
(check-sat)
