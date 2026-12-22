(** Exchanges the two of a pair. *)
Definition swap {A B : Type} (p : A * B) : B * A := (snd p, fst p).

Lemma swap_twice {A B : Type} (p : A * B) : swap (swap p) = p.
Proof. destruct p. reflexivity. Qed.
