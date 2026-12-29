(* When is (x + y)^2 the same as x^2 + y^2, "the freshman's dream"? *)
Set Warnings "-notation-overridden,-ambiguous-paths".
From mathcomp Require Import boot algebra.
Import GRing.Theory.
Local Open Scope ring_scope.

(* It is false for numbers, but true in every ring where 1 + 1 = 0. *)
Theorem freshmans_dream (R : comPzRingType) (x y : R) :
  1 + 1 = 0 :> R -> (x + y) ^+ 2 = x ^+ 2 + y ^+ 2.
Proof.
move=> two.
rw sqrrD.
have -> : x * y *+ 2 = 0 by rw -mulr_natr mulr2n two mulr0.
by rw addr0.
Qed.

(* The library knows much of matrices: the determinant of a product
   is the product of the determinants. *)
Theorem det_product (R : comPzRingType) n (A B : 'M[R]_n) :
  \det (A *m B) = \det A * \det B.
Proof. exact: det_mulmx. Qed.

Check det_product.
