(** What a site's own theory may hold (checks.rocq-tests): an axiom, a gap, and what rests on each. *)

Axiom small : forall n, n < 5.

Theorem smaller : forall n, n < 6.
Proof. intros n. apply le_S, small. Qed.

Theorem none : forall n, n < 0.
Proof. Admitted.

Theorem below : forall n, n < 1.
Proof. intros n. apply le_S, none. Qed.
