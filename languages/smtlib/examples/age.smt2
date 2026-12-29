; The epitaph of Diophantus, a riddle of about the year 500: a sixth
; of his life he was a child, a twelfth later he had a beard, a
; seventh later he married, and in the fifth year after that he had
; a son. The son lived half as long as the father, who died four
; years after him. How old did Diophantus get?
(declare-const life Real)

(define-fun wedding () Real
  (+ (/ life 6) (/ life 12) (/ life 7)))
(define-fun son-is-born () Real (+ wedding 5))
(define-fun son-dies () Real (+ son-is-born (/ life 2)))

(assert (= life (+ son-dies 4)))
(check-sat)
(get-value (life wedding son-is-born son-dies))

(echo "Is there another answer?")
(assert (not (= life 84)))
(check-sat)
