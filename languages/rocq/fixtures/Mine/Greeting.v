From Stdlib Require Import Lia.
From RecordUpdate Require Import RecordSet.
Import RecordSetNotations.

Record greeting := { times : nat; loud : bool }.
#[export] Instance settable_greeting : Settable greeting := settable! Build_greeting <times; loud>.

(** Greets once more. *)
Definition again (g : greeting) : greeting := g <| times ::= S |>.

Lemma again_more (g : greeting) : times g < times (again g).
Proof. destruct g. simpl. lia. Qed.
