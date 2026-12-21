; Colour a map of Australia so that no two neighbours have the same colour.
(declare-datatype Colour ((red) (green) (blue)))
(declare-datatype State ((WA) (NT) (SA) (Q) (NSW) (V) (T)))
(declare-fun colour (State) Colour)

(define-fun differ ((a State) (b State)) Bool
  (not (= (colour a) (colour b))))
(assert (and (differ WA NT) (differ WA SA) (differ NT SA) (differ NT Q)
             (differ SA Q) (differ SA NSW) (differ SA V) (differ Q NSW)
             (differ NSW V)))
(assert (= (colour SA) red))
(assert (= (colour WA) green))

(check-sat)
(get-model)

(echo "Are two colours enough?")
(assert (forall ((s State)) (not (= (colour s) blue))))
(check-sat)
