; A farm has chickens and rabbits: 35 heads and 94 feet.
(declare-const chickens Int)
(declare-const rabbits Int)
(assert (>= chickens 0))
(assert (>= rabbits 0))
(assert (= (+ chickens rabbits) 35))

(push)
(assert (= (+ (* 2 chickens) (* 4 rabbits)) 94))
(check-sat)
(get-model)
(pop)

; To prove a claim, ask for a counterexample: `unsat` means there is none.
(echo "Can the number of feet be odd?")
(assert (= (mod (+ (* 2 chickens) (* 4 rabbits)) 2) 1))
(check-sat)
