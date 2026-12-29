/**
 * The OxCaml toplevel runs a document as the structures of a compiled file,
 * not phrase by phrase (the framework's docs/plan.md D25), in both toplevel variants under
 * Node. A program runs exactly when it compiles: a function's modes may follow
 * from a use further down; a directive ends a structure; an expression that
 * ends one prints its value; a type error stops its structure. Each run's `Scanf` reads
 * its own input, as in OCaml. Nix's
 * `oxcaml-structure` runs it:
 *
 *   node languages/oxcaml/structure.check.ts <built package>
 */
import assert from "node:assert/strict";
import { checker, checkMerlin, checkScanf, loadPackage, session } from "../ocaml/harness.ts";

const { packageDir, manifest } = await loadPackage(process.argv[2], "structure.check.ts");

const failures: string[] = [];
const check = checker(failures);

/** A function that does not keep `f`, passed where `f` is `local once`. */
const onceFromUse = `let map_fst (a, b) f = (f a, b)

let use (h : int * int -> (int -> int) @ local once -> int * int) =
  h (1, 2) (fun x -> x + 1)

let () =
  let a, b = use map_fst in
  Printf.printf "%d %d\\n" a b
`;

/** \`apply\` passes a stack-allocated list: its parameters are local. */
const localFromUse = `let apply f x =
  let r = f x in
  r

let rec count (local_ xs : int list) =
  match xs with [] -> 0 | _ :: rest -> 1 + count rest

let n () =
  let k = apply count (stack_ [ 1; 2; 3 ]) in
  k

let () = print_int (n ())
`;

/** A record that is unique where \`consume\` takes it, through \`apply\`. */
const uniqueFromUse = `type box = { mutable v : int }
let consume (b : box @ unique) = b.v
let apply f x = f x
let r = apply consume { v = 7 }
;;
r
`;

const count = Math.max(...manifest.workers.map((w) => w.variants.length));
for (let i = 0; i < count; i++) {
  const label = `variant ${i}`;
  const s = await session(packageDir, manifest, i);
  const messages = (items: Parameters<typeof s.diagnosticsItem>[0]) =>
    (s.diagnosticsItem(items) ?? []).map((d) => d.message);
  try {
    await check(`${label}: Scanf reads each run's own input, from its start`, () => checkScanf(s));
    await check(
      `${label}: Merlin finds a name's places, renames it, and helps to write a call and a match`,
      () => checkMerlin(s),
    );

    await check(`${label}: a parameter that is local once because of a later use`, async () => {
      const run = await s.produce("run", onceFromUse);
      assert.equal(run.status, "ok", s.text(run.items));
      assert.equal(
        s.text(run.items),
        "2 2\n" +
          "val map_fst : 'a * 'b -> ('a -> 'c) @ local once -> 'c * 'b = <fun>\n" +
          "val use : (int * int -> (int -> int) @ local once -> int * int) -> int * int =\n  <fun>",
      );
    });

    await check(`${label}: a parameter that is local because of a later use`, async () => {
      const run = await s.produce("run", localFromUse);
      assert.equal(run.status, "ok", s.text(run.items));
      assert.equal(
        s.text(run.items),
        "3val apply : ('a @ local -> 'b) -> 'a @ local -> 'b = <fun>\n" +
          "val count : int list @ local -> int = <fun>\n" +
          "val n : unit -> int = <fun>",
      );
    });

    await check(`${label}: a parameter that is unique because of a later use`, async () => {
      const run = await s.produce("run", uniqueFromUse);
      assert.equal(run.status, "ok", s.text(run.items));
      assert.match(s.text(run.items), /val apply : \('a @ unique -> 'b\) -> 'a @ unique -> 'b/);
      assert.match(s.text(run.items), /- : int = 7$/);
    });

    await check(`${label}: ";;" does not split a structure`, async () => {
      const run = await s.produce("run", localFromUse.replace("\n\nlet rec", "\n;;\nlet rec"));
      assert.equal(run.status, "ok", s.text(run.items));
    });

    await check(`${label}: each definition is printed as the toplevel prints it`, async () => {
      const run = await s.produce(
        "run",
        "type t = A | B\nmodule M = struct let x = 1 end\nexception E of int\nlet v = M.x\nlet w = v + 1\n",
      );
      assert.equal(run.status, "ok", s.text(run.items));
      assert.equal(
        s.text(run.items),
        "type t = A | B\nmodule M : sig val x : int end\nexception E of int\nval v : int = 1\nval w : int = 2",
      );
    });

    await check(`${label}: an expression that ends the document prints its value`, async () => {
      const run = await s.produce("run", "let a = 20\nlet b = a + 1\n;;\nb * 2\n");
      assert.equal(run.status, "ok", s.text(run.items));
      assert.deepEqual(
        run.items.map((item) => (item.data as { text: string }).text),
        ["val a : int = 20\nval b : int = 21", "- : int = 42"],
      );
    });

    await check(`${label}: a directive ends a structure`, async () => {
      const split = await s.produce(
        "run",
        "let map_fst (a, b) f = (f a, b)\n;;\n#show map_fst\n;;\n" +
          "let use (h : int * int -> (int -> int) @ local once -> int * int) = h (1, 2) Fun.id\n" +
          "let r = use map_fst\n",
      );
      assert.equal(split.status, "error");
      assert.match(s.text(split.items), /val map_fst : 'a \* 'b -> \('a -> 'c\) -> 'c \* 'b/);
      assert.match(messages(split.items)[0] ?? "", /is not compatible with type/);
      // The same definitions with no directive between them compile.
      const whole = await s.produce(
        "run",
        "let map_fst (a, b) f = (f a, b)\n" +
          "let use (h : int * int -> (int -> int) @ local once -> int * int) = h (1, 2) Fun.id\n" +
          "let r = use map_fst\n",
      );
      assert.equal(whole.status, "ok", s.text(whole.items));
    });

    await check(`${label}: a type error stops its structure, not the next one`, async () => {
      const run = await s.produce(
        "run",
        'let () = print_string "never"\nlet a = 1\nlet b : int = "x"\nlet c = 3\n;;\nc\n;;\n' +
          "#show_type int\n;;\nlet d = 4\n",
      );
      assert.equal(run.status, "error");
      const text = s.text(run.items);
      assert.ok(!text.includes("never"), text);
      assert.ok(!text.includes("val a") && !text.includes("val c"), text);
      assert.ok(text.includes("val d : int = 4"), text);
      const found = s.diagnosticsItem(run.items) ?? [];
      assert.equal(found.length, 1, JSON.stringify(found));
      assert.equal(found[0]?.range.start.line, 2);
      assert.match(found[0]?.message ?? "", /has type string but an expression was expected/);
    });

    await check(`${label}: a [@zero_alloc] is said to be unchecked`, async () => {
      const run = await s.produce(
        "run",
        "let[@zero_alloc] pair x = (x, x)\nlet[@zero_alloc assume] id x = x\n",
      );
      assert.equal(run.status, "ok", s.text(run.items));
      const found = s.diagnosticsItem(run.items) ?? [];
      assert.deepEqual(
        found.map((d) => [d.severity, d.range.start.line]),
        [[2, 0]],
      );
      assert.match(found[0]?.message ?? "", /zero_alloc is not checked here/);
    });

    await check(`${label}: an effect is performed without an alert`, async () => {
      const text =
        "type _ Effect.t += Get : int Effect.t\n" +
        "let r = match Effect.perform Get + 1 with\n" +
        "  | n -> n\n" +
        "  | effect Get, k -> Effect.Deep.continue k 41\n";
      const run = await s.produce("run", text);
      assert.equal(run.status, "ok", s.text(run.items));
      assert.match(s.text(run.items), /val r : int = 42/);
      assert.deepEqual(s.diagnosticsItem(run.items) ?? [], []);
      assert.deepEqual(await s.published(s.open(text)), []);
    });

    // The description says it: 31 in WebAssembly, 32 in JavaScript.
    await check(`${label}: an int has ${31 + i} bits`, async () => {
      const run = await s.produce("run", "let () = print_int Sys.int_size\n");
      assert.equal(s.text(run.items), String(31 + i));
    });

    await check(`${label}: an exception stops the rest of its structure`, async () => {
      const run = await s.produce(
        "run",
        'let () = print_string "before "\nlet () = failwith "boom"\nlet () = print_string "after"\n',
      );
      assert.equal(run.status, "error");
      assert.equal(s.text(run.items).startsWith("before "), true, s.text(run.items));
      assert.ok(!s.text(run.items).includes("after"));
      assert.match(messages(run.items)[0] ?? "", /Failure "boom"/);
    });
  } finally {
    await s.close();
  }
}

process.exit(failures.length === 0 ? 0 : 1);
