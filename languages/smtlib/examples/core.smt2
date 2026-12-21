; When can the meeting start? Each rule has a name, so the solver can say
; which ones contradict each other.
(set-option :produce-unsat-cores true)
(declare-const start Int)

(assert (! (and (>= start 9) (<= start 16)) :named office-hours))
(assert (! (>= start 13) :named ann-has-class))
(assert (! (not (= start 14)) :named room-is-taken))

(push)
(assert (! (<= (+ start 2) 14) :named bob-leaves-at-two))
(check-sat)
(get-unsat-core)
(pop)

(echo "And if Bob can stay?")
(check-sat)
(get-value (start))
