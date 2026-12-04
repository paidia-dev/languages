Lemma add_zero : forall n : nat, n + 0 = n.
Proof.
  intros n. induction n as [| k IH].
  - reflexivity.
  - simpl. rewrite IH. reflexivity.
Qed.

Check add_zero.
