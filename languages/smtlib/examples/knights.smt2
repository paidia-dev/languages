; On an island live knights, who always tell the truth, and knaves,
; who always lie. Anna says: Ben is a knave. Ben says: Anna and Cleo
; are of the same kind. What are the three?
(declare-datatype Kind ((knight) (knave)))
(declare-datatype Person ((Anna) (Ben) (Cleo)))
(declare-fun kind (Person) Kind)

; What a person says is true exactly if the person is a knight.
(define-fun says ((p Person) (claim Bool)) Bool
  (= (= (kind p) knight) claim))

(assert (says Anna (= (kind Ben) knave)))
(assert (says Ben (= (kind Anna) (kind Cleo))))

(echo "Can Anna be a knight?")
(check-sat-assuming ((= (kind Anna) knight)))
(echo "Can Anna be a knave?")
(check-sat-assuming ((= (kind Anna) knave)))
(echo "Can Cleo be a knight?")
(check-sat-assuming ((= (kind Cleo) knight)))

(echo "One of the ways it can be:")
(check-sat)
(get-value ((kind Anna) (kind Ben) (kind Cleo)))
