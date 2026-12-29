(* A list has the same sum when it is turned round. *)
From Stdlib Require Import List Arith.
Import ListNotations.

Fixpoint total (l : list nat) : nat :=
  match l with
  | [] => 0
  | x :: l => x + total l
  end.

Theorem total_app : forall l m, total (l ++ m) = total l + total m.
Proof.
  induction l as [|x l IH]; intros m; simpl.
  - reflexivity.
  - rewrite IH, Nat.add_assoc. reflexivity.
Qed.

Theorem total_rev : forall l, total (rev l) = total l.
Proof.
  induction l as [|x l IH]; simpl.
  - reflexivity.
  - rewrite total_app, IH, Nat.add_comm. simpl.
    rewrite Nat.add_0_r. reflexivity.
Qed.

Compute total [1; 2; 3].
