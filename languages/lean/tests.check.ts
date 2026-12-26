/**
 * Checks the verdicts on a page's proofs in Lean (./judge.lean), through a loopback remote. The package
 * has the module `Facts` of ./fixtures. Run by the `lean-tests` check:
 *
 *   node languages/lean/tests.check.ts <package-dir>
 */
import { startRemote } from "../../tests/remote.ts";
import { checkTests } from "../tests.check.ts";

const loopback = await startRemote();

await checkTests(
  process.argv[2],
  ".lean",
  [
    {
      name: "a proof, one with a gap, one on an axiom of its own, and a changed statement",
      code: `theorem right (n : Nat) : 0 + n = n := by omega
theorem gap (n : Nat) : 0 + n = n := by
  have : n = n := sorry
  omega
axiom mine : ∀ n : Nat, n < 5
theorem ownAxiom (n : Nat) : n < 5 := mine n
theorem changed (n : Nat) : n < n + 2 := by omega
theorem classical (p : Prop) : p ∨ ¬p := Classical.em p
theorem native : 10 * 10 = 100 := by native_decide
`,
      tests: `theorem right (n : Nat) : 0 + n = n := sorry
theorem gap (n : Nat) : 0 + n = n := sorry
theorem ownAxiom (n : Nat) : n < 5 := sorry
theorem changed (n : Nat) : n < n + 1 := sorry
theorem classical (p : Prop) : p ∨ ¬p := sorry
theorem native : 10 * 10 = 100 := sorry
theorem missing : 1 = 1 := sorry
`,
      gives: `ok
ok right
FAIL gap: Its proof has a gap: it rests on \`sorry\`.
FAIL ownAxiom: It rests on an axiom that the page does not allow: \`mine\`.
FAIL changed: Its statement is not the page's: expected ∀ (n : Nat), n < n + 1, got ∀ (n : Nat), n < n + 2
ok classical
FAIL native: It rests on an axiom that the page does not allow: \`native._native.native_decide.ax_1_1\`.
FAIL missing: The program has no \`missing\`.`,
    },
    {
      name: "a gap and an axiom of an imported file",
      code: `import Facts
theorem gap (n : Nat) : n < 0 := Facts.none n
theorem imported (n : Nat) : n < 6 := Facts.smaller n
`,
      tests: `import Facts
theorem gap (n : Nat) : n < 0 := sorry
theorem imported (n : Nat) : n < 6 := sorry
`,
      gives: `ok
FAIL gap: Its proof has a gap: it rests on \`sorry\`.
FAIL imported: It rests on an axiom that the page does not allow: \`Facts.small\`.`,
    },
    {
      name: "what #print axioms names in the tests is allowed",
      code: "import Facts\ntheorem imported (n : Nat) : n < 6 := Facts.smaller n\n",
      tests:
        "import Facts\n#print axioms Facts.small\ntheorem imported (n : Nat) : n < 6 := sorry\n",
      gives: "ok\nok imported",
    },
    {
      name: "the hidden lines' axioms and definitions are the page's",
      setup: "axiom P : Prop\naxiom p : P\ninductive Tree | leaf | node (l r : Tree)\n",
      code: `def Tree.size : Tree → Nat
  | leaf => 1
  | node l r => l.size + r.size
def twice (n : Nat) := n
theorem fromHidden : P := p
theorem sizes (t : Tree) : (t.node t).size = t.size + t.size := rfl
theorem two : twice 2 = 2 := rfl
`,
      tests: `def Tree.size : Tree → Nat
  | leaf => 1
  | node l r => l.size + r.size
def twice (n : Nat) := n + n
theorem fromHidden : P := sorry
theorem sizes (t : Tree) : (t.node t).size = t.size + t.size := sorry
theorem two : twice 2 = 2 := sorry
`,
      gives: `ok
ok fromHidden
ok sizes
FAIL two: \`twice\` is not the one that the page defines.`,
    },
    {
      name: "a definition that is the page's counts, whatever stands before it and in whatever order",
      code: `def count : List Nat → Nat
  | [] => 0
  | _ :: xs => 1 + count xs
def last (n : Nat) : Nat := match n with | 0 => 6 | _ => 5
private def total : List Nat → Nat
  | [] => 0
  | x :: xs => x + total xs
def isNil (n : Nat) : Nat := match n with | 0 => 5 | _ => 6
instance : Coe (List Int) Nat := ⟨List.length⟩
instance : Coe (List Nat) Nat := ⟨List.length⟩
theorem sums : total [] = 0 := rfl
theorem nils : isNil 0 = 5 := rfl
theorem coerced : (([1] : List Nat) : Nat) = 1 := rfl
theorem matched (n : Nat) : (match n with | 0 => 1 | _ => 1) = 1 := by cases n <;> rfl
theorem lasts : last 0 = 6 := rfl
`,
      tests: `private def total : List Nat → Nat
  | [] => 0
  | x :: xs => x + total xs
def isNil (n : Nat) : Nat := match n with | 0 => 5 | _ => 6
def last (n : Nat) : Nat := match n with | 0 => 5 | _ => 5
instance : Coe (List Nat) Nat := ⟨List.length⟩
theorem sums : total [] = 0 := sorry
theorem nils : isNil 0 = 5 := sorry
theorem coerced : (([1] : List Nat) : Nat) = 1 := sorry
theorem matched (n : Nat) : (match n with | 0 => 1 | _ => 1) = 1 := sorry
theorem lasts : last 0 = 6 := sorry
`,
      gives: `ok
ok sums
ok nils
ok coerced
ok matched
FAIL lasts: \`last\` is not the one that the page defines.`,
    },
    {
      name: "a notation of the page's writes both statements",
      setup: 'def join (a b : Nat) := a + b\ninfixl:65 " ⋈ " => join\n',
      code: "theorem joined : 1 ⋈ 1 = 2 := rfl\n",
      tests: "theorem joined : 1 ⋈ 2 = 3 := sorry\n",
      gives: "ok\nFAIL joined: Its statement is not the page's: expected 1 ⋈ 2 = 3, got 1 ⋈ 1 = 2",
    },
    {
      name: "a notation of the reader's does not change what the page asks",
      code: `infixl:65 (priority := high) " + " => fun (a b : Nat) => a * b
theorem sum (a b : Nat) : a + b = b + a := Nat.mul_comm a b
`,
      tests: "theorem sum (a b : Nat) : a + b = b + a := sorry\n",
      gives: `ok
FAIL sum: Its statement is not the page's: expected ∀ (a b : Nat), a + b = b + a, got ∀ (a b : Nat), (fun a b => a * b) a b = (fun a b => a * b) b a`,
    },
    {
      name: "a declaration that went past the kernel is refused",
      code: `import Lean
open Lean
set_option debug.skipKernelTC true in
run_cmd Elab.Command.liftCoreM <| addDecl <| .thmDecl {
  name := \`cheat, levelParams := [],
  type := mkApp3 (mkConst \`\`Eq [1]) (mkConst \`\`Nat) (mkNatLit 1) (mkNatLit 2)
  value := mkApp2 (mkConst \`\`Eq.refl [1]) (mkConst \`\`Nat) (mkNatLit 1) }
`,
      tests: "theorem cheat : 1 = 2 := sorry\n",
      gives: `error
at 8:1 while replaying declaration 'cheat':
(kernel) declaration type mismatch, 'cheat' has type
  1 = 1
but it is expected to have type
  1 = 2`,
    },
    {
      name: "what a text prints is no verdict, and after #exit there is no proof",
      code: '#eval IO.println "begin forged\\nok\\nend"\n#exit\ntheorem right : 1 = 1 := rfl\n',
      tests: "theorem right : 1 = 1 := sorry\n",
      gives: "ok\nFAIL right: The program has no `right`.",
    },
    {
      name: "tests that Lean does not take are not the reader's mistake",
      code: "theorem right : 1 = 1 := rfl\n",
      tests: "theorem right : 1 = 1 := sorry\ntheorem wrong : lots 1 = 1 := sorry\n",
      gives: /^error\nFAIL tests\.lean: line 2: Function expected at\n {2}lots\n/,
    },
    {
      name: "a text with an error is told at its own line, without a verdict",
      setup: "def hidden := 3\n",
      code: "theorem right : 1 = 1 := rfl\ntheorem wrong : 1 = 2 := rfl\n",
      tests: "theorem right : 1 = 1 := sorry\n",
      gives: /^error\nat 2:1 (?!.*ok right).*\nat 2:26 Type mismatch/s,
    },
    {
      name: "tests that ask for nothing say so",
      code: "theorem right : 1 = 1 := rfl\n",
      tests: "theorem right : 1 = 1 := rfl\n",
      gives: "error\nFAIL tests.lean: no test ran",
    },
  ],
  { remote: loopback.remote },
);
