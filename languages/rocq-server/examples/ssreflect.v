(* What does a row of Pascal's triangle add up to? *)
Set Warnings "-notation-overridden,-ambiguous-paths".
From mathcomp Require Import boot.

(* 'C(n, k) is the number k of row n: so many ways there are to
   choose k of n things. *)
Eval compute in [seq 'C(6, k) | k <- iota 0 7].

(* To a power of two, as each thing is in or out. *)
Theorem pascal_row n : \sum_(k < n.+1) 'C(n, k) = 2 ^ n.
Proof.
rw -[2]/(1 + 1) expnDn.
apply: eq_bigr => k _.
by rw !exp1n !muln1.
Qed.
