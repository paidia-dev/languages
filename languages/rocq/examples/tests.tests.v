From Stdlib Require Import List.
Import ListNotations.

Fixpoint total (l : list nat) : nat :=
  match l with
  | [] => 0
  | x :: l => x + total l
  end.

Theorem total_app : forall l m, total (l ++ m) = total l + total m.
Admitted.

Theorem total_rev : forall l, total (rev l) = total l.
Admitted.
