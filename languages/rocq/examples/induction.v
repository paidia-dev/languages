(* Everybody shakes hands with everybody else. How often is that? *)
From Stdlib Require Import Arith.

(* The last guest to come shakes the hands of all before. *)
Fixpoint handshakes (guests : nat) : nat :=
  match guests with
  | O => 0
  | S before => before + handshakes before
  end.
Compute handshakes 23.

(* So it is half of n times n - 1, for any number of guests. *)
Theorem half_of : forall n, 2 * handshakes n + n = n * n.
Proof.
  intros n. induction n as [| n IH].
  - reflexivity.
  - replace (S n * S n) with (n * n + 2 * n + 1) by ring.
    rewrite <- IH. simpl. ring.
Qed.
