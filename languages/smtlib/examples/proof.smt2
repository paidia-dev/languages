; Socrates. The solver looks for a world where the premises hold and the
; conclusion does not. There is none, and the proof says why.
(set-option :produce-proofs true)
(declare-sort Being 0)
(declare-const socrates Being)
(declare-fun human (Being) Bool)
(declare-fun mortal (Being) Bool)

(assert (forall ((x Being)) (=> (human x) (mortal x))))
(assert (human socrates))
(assert (not (mortal socrates)))
(check-sat)
