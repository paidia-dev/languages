Set Warnings "-notation-overridden,-ambiguous-paths".
From mathcomp Require Import boot.

(* Gauss's sum, with a big operator. *)
Lemma gauss n : 2 * (\sum_(0 <= i < n.+1) i) = n * n.+1.
Proof.
elim: n => [|n IHn]; first by rw big_nat1.
by rw big_nat_recr //= mulnDr IHn -mulnDl addn2 mulnC.
Qed.

Check gauss.
Eval compute in 7 \in [seq x <- iota 0 10 | odd x].
