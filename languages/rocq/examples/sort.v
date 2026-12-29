(* A way to sort a list, and the proof that it always works. *)
From Stdlib Require Import List PeanoNat.
Import ListNotations.

(* Each number gets its place among those that are sorted. *)
Fixpoint insert (x : nat) (l : list nat) : list nat :=
  match l with
  | [] => [x]
  | y :: r => if x <=? y then x :: y :: r else y :: insert x r
  end.
Definition sort := fold_right insert [].
Compute sort [31; 41; 5; 92; 6; 53; 58].

(* In order: no number is greater than the one after it. *)
Fixpoint ordered (l : list nat) : Prop :=
  match l with
  | x :: (y :: _) as r => x <= y /\ ordered r
  | _ => True
  end.

Lemma insert_ordered x l : ordered l -> ordered (insert x l).
Proof.
  induction l as [| y r IH]; simpl; [easy |].
  destruct (Nat.leb_spec x y); [easy |].
  destruct r as [| z r]; simpl in *; [auto using Nat.lt_le_incl |].
  destruct (x <=? z); simpl in *; intuition auto using Nat.lt_le_incl.
Qed.

Theorem sort_ordered l : ordered (sort l).
Proof.
  induction l as [| x l IH].
  - easy.
  - apply insert_ordered, IH.
Qed.
