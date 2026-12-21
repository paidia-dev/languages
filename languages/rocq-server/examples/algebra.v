Set Warnings "-notation-overridden,-ambiguous-paths".
From mathcomp Require Import boot algebra.
Import GRing.Theory.
Local Open Scope ring_scope.

(* A square in any commutative ring. *)
Lemma square_of_sum (R : comPzRingType) (x y : R) :
  (x + y) ^+ 2 = x ^+ 2 + x * y *+ 2 + y ^+ 2.
Proof. exact: sqrrD. Qed.

(* The determinant of a product, for matrices over it. *)
Lemma det_product (R : comPzRingType) n (A B : 'M[R]_n) :
  \det (A *m B) = \det A * \det B.
Proof. exact: det_mulmx. Qed.

Check det_product.
