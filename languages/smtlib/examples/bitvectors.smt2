; A binary search looks in the middle, at (low + high) / 2. For years
; nobody saw the bug: a large sum wraps around. Here with bytes.
(declare-const low (_ BitVec 8))
(declare-const high (_ BitVec 8))
(assert (bvule low high))

(define-fun between ((m (_ BitVec 8))) Bool
  (and (bvule low m) (bvule m high)))

(echo "Can (low + high) / 2 lie outside?")
(push)
(assert (not (between (bvudiv (bvadd low high) #x02))))
; An example with small numbers in it.
(assert (= low #x60))
(assert (= high #xa0))
(check-sat)
(get-value (low high (bvadd low high) (bvudiv (bvadd low high) #x02)))
(pop)

(echo "Can low + (high - low) / 2?")
(assert (not (between (bvadd low (bvudiv (bvsub high low) #x02)))))
(check-sat)
