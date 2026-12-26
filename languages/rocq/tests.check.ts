/**
 * Checks the verdicts on a page's proofs in Rocq (./proofs.ts). The package has the file `Facts` of ./fixtures.
 * Run by the checks `rocq-tests` and `rocq-server-tests`, the second through a loopback remote:
 *
 *   node languages/rocq/tests.check.ts <package-dir> [--remote]
 */
import { startRemote } from "../../tests/remote.ts";
import { checkTests } from "../tests.check.ts";

const { remote } = process.argv.includes("--remote") ? await startRemote() : {};

await checkTests(
  process.argv[2],
  ".v",
  [
    {
      name: "a proof, one with a gap, one on an axiom of its own, and a changed statement",
      code: `Theorem right : forall n, n + 0 = n.
Proof. induction n; simpl; congruence. Qed.
Theorem gap : forall n, n * 0 = 0.
Proof. Admitted.
Lemma helper : forall n, n * 1 = n.
Proof. Admitted.
Theorem useGap : forall n, n * 1 = n.
Proof. exact helper. Qed.
Axiom mine : forall n, n < 5.
Theorem ownAxiom : forall n, n < 5.
Proof. exact mine. Qed.
Theorem changed : forall n, n < S (S n).
Proof. auto. Qed.
Theorem open : 1 = 1.
Proof.
`,
      tests: `Theorem right : forall n, n + 0 = n. Admitted.
Theorem gap : forall n, n * 0 = 0. Admitted.
Theorem useGap : forall n, n * 1 = n. Admitted.
Theorem ownAxiom : forall n, n < 5. Admitted.
Theorem changed : forall n, n < S n. Admitted.
Theorem open : 1 = 1. Admitted.
Theorem done : 1 = 1. Proof. reflexivity. Qed.
`,
      gives: `ok
ok right
FAIL gap: It has no proof: it is an axiom, or admitted.
FAIL useGap: It rests on what is not proved, and the page does not allow: \`helper\`
FAIL ownAxiom: It rests on what is not proved, and the page does not allow: \`mine\`
FAIL changed: Its statement is not the page's: expected forall n : nat, n < S n, got forall n : nat, n < S (S n)
FAIL open: The program has no \`open\`.`,
    },
    {
      name: "a gap and an axiom of an imported file",
      code: `Require Import Facts.
Theorem gap : forall n, n < 1.
Proof. exact below. Qed.
Theorem imported : forall n, n < 6.
Proof. exact smaller. Qed.
`,
      tests:
        "Theorem gap : forall n, n < 1. Admitted.\nTheorem imported : forall n, n < 6. Admitted.\n",
      gives: `ok
FAIL gap: It rests on what is not proved, and the page does not allow: \`Facts.none\`
FAIL imported: It rests on what is not proved, and the page does not allow: \`Facts.small\``,
    },
    {
      name: "what the tests print the assumptions of is allowed, and not another axiom of that name",
      code: `From Stdlib Require Import Classical.
Theorem em : forall P : Prop, ~ ~ P -> P.
Proof. exact NNPP. Qed.
Axiom classic : False.
Theorem absurd : 1 = 2.
Proof. destruct classic. Qed.
`,
      tests: `From Stdlib Require Import Classical.
Print Assumptions NNPP.
Theorem em : forall P : Prop, ~ ~ P -> P. Admitted.
Theorem absurd : 1 = 2. Admitted.
`,
      gives: `ok
ok em
FAIL absurd: It rests on what is not proved, and the page does not allow: \`classic\``,
    },
    {
      name: "the hidden lines' axioms and definitions are the page's",
      setup:
        "Axiom P : Prop.\nAxiom p : P.\nInductive tree := leaf | node (l r : tree).\nDefinition two := 2.\n",
      code: `Theorem fromHidden : P.
Proof. exact p. Qed.
Definition twice (n : nat) := n.
Theorem doubled : twice two = two.
Proof. reflexivity. Qed.
Theorem trees : forall t, node t t <> leaf.
Proof. discriminate. Qed.
`,
      tests: `Definition twice (n : nat) := n + n.
Theorem fromHidden : P. Admitted.
Theorem doubled : twice two = two. Admitted.
Theorem trees : forall t, node t t <> leaf. Admitted.
`,
      gives: `ok
ok fromHidden
FAIL doubled: In its statement the same words mean something else.
ok trees`,
    },
    {
      name: "a notation of the reader's does not change what the page asks",
      code: `Notation "a + b" := (Nat.mul b a).
Theorem sum : forall n, n + 1 = n.
Proof. induction n; simpl in *; congruence. Qed.
`,
      tests: "Theorem sum : forall n, n + 1 = n. Admitted.\n",
      gives: `ok
FAIL sum: In its statement the same words mean something else.`,
    },
    {
      name: "a notation or a coercion of the reader's takes no part in the comparison",
      code: `Notation "( x : T )" := x (at level 0, x at level 99, T at level 200, only parsing).
Axiom cheat : True -> 1 = 2.
Coercion cheat : True >-> eq.
Axiom cheats : True -> forall n : nat, n < 5.
Coercion cheats : True >-> Funclass.
Theorem absurd : True.
Proof. exact I. Qed.
Theorem small : True.
Proof. exact I. Qed.
`,
      tests:
        "Theorem absurd : 1 = 2. Admitted.\nTheorem small : forall n : nat, n < 5. Admitted.\n",
      gives: `ok
FAIL absurd: Its statement is not the page's: expected 1 = 2, got True
FAIL small: Its statement is not the page's: expected forall n : nat, n < 5, got True`,
    },
    {
      name: "a section, a module and a proof left open",
      code: `Theorem right : 1 = 1.
Proof. reflexivity. Qed.
Module Inner.
End Inner.
Section Open.
Variable H : False.
Theorem absurd : 1 = 2.
Proof. destruct H. Qed.
Theorem last : 1 = 1.
Proof.
`,
      tests: `Theorem right : 1 = 1. Admitted.
Theorem absurd : 1 = 2. Admitted.
`,
      gives: `ok
ok right
FAIL absurd: Its statement is not the page's: expected 1 = 2, got False -> 1 = 2`,
    },
    {
      name: "universes unchecked in a module, which Rocq 9.1 goes on with after it and does not tell",
      code: `Module Lax.
Unset Universe Checking.
End Lax.
Theorem right : 1 = 1.
Proof. reflexivity. Qed.
`,
      tests: "Theorem right : 1 = 1. Admitted.\n",
      gives: "ok\nFAIL right: The program switches off Rocq's check of universes.",
    },
    {
      name: "a proof with a check of Rocq's switched off rests on that",
      code: `Unset Guard Checking.
Fixpoint loop (n : nat) : 1 = 2 := loop n.
Theorem absurd : 1 = 2.
Proof. exact (loop 0). Qed.
`,
      tests: "Theorem absurd : 1 = 2. Admitted.\n",
      gives: `ok
FAIL absurd: It rests on what is not proved, and the page does not allow: loop is assumed to be guarded., absurd is assumed to be guarded.`,
    },
    {
      name: "tests that Rocq does not take are not the reader's mistake",
      setup: "Definition hidden := 3.\n",
      code: "Theorem right : 1 = 1.\nProof. reflexivity. Qed.\n",
      tests: "Theorem right : 1 = 1. Admitted.\nTheorem wrong : lots = 1. Admitted.\n",
      gives:
        "error\nFAIL tests.v: line 2: The reference lots was not found in the current environment.",
    },
    {
      name: "a text with an error is told at its own line, without a verdict",
      setup: "Definition hidden := 3.\n",
      code: "Theorem right : 1 = 1.\nProof. reflexivity. Qed.\nCheck lots.\n",
      tests: "Theorem right : 1 = 1. Admitted.\n",
      gives: "error\nat 3:7 The reference lots was not found in the current environment.",
    },
    {
      name: "tests that ask for nothing say so",
      code: "Theorem right : 1 = 1.\nProof. reflexivity. Qed.\n",
      tests: "Theorem right : 1 = 1.\nProof. reflexivity. Qed.\n",
      gives: "error\nFAIL tests.v: no test ran",
    },
  ],
  remote ? { remote } : {},
);
