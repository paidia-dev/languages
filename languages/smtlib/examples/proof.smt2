; In a village the barber shaves exactly those who do not shave
; themselves. Does the barber shave himself? There can be no such
; village, and the output Proof says why.
(set-option :produce-proofs true)
(declare-sort Villager 0)
(declare-const barber Villager)
(declare-fun shaves (Villager Villager) Bool)

(assert (forall ((v Villager))
  (= (shaves barber v) (not (shaves v v)))))
(check-sat)
