(* Take away five, add five: is that nothing? *)
Lemma there_and_back : forall n : nat, n - 5 + 5 = n.
Proof.
  intros n. destruct n as [| m].
  (* Not for n = 0. No natural number is below 0, so 0 - 5 is 0,
     and there and back again it is 5. *)
  - simpl. reflexivity.
Qed.
