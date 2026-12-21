; Z3 checks the sort of every term: 1 is an integer, not eight bits (#x01).
; An error does not end the script.
(declare-const n (_ BitVec 8))
(assert (= (bvadd n 1) #x00))
(assert (bvugt n #x0f))
(check-sat)
