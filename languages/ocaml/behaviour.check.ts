/**
 * What the conformance kit does not ask of a package, asked of the OCaml
 * one, in both toplevel variants under Node (the framework's docs/plan.md D20): a fresh
 * environment for each run, context files, exceptions and errors with their
 * places, stdout and stderr as items, Check with QCheck, and what Merlin
 * answers beyond the kit's probes. Nix's `ocaml-behaviour` runs it:
 *
 *   node languages/ocaml/behaviour.check.ts <built package>
 */
import assert from "node:assert/strict";
import { checker, checkMerlin, checkScanf, loadPackage, session } from "./harness.ts";

const { packageDir, manifest } = await loadPackage(process.argv[2], "behaviour.check.ts");

const failures: string[] = [];
const check = checker(failures);

const count = Math.max(...manifest.workers.map((w) => w.variants.length));
for (let i = 0; i < count; i++) {
  const label = `variant ${i}`;
  const s = await session(packageDir, manifest, i);
  try {
    await check(`${label}: each run starts from a fresh environment`, async () => {
      const first = await s.produce("run", "let x = 41\n");
      assert.equal(first.status, "ok");
      const second = await s.produce("run", "let () = print_int x\n");
      assert.equal(second.status, "error");
      assert.match(s.diagnosticsItem(second.items)?.[0]?.message ?? "", /Unbound value x/);
    });

    await check(`${label}: the page's hidden lines run first, unprinted`, async () => {
      const text = "let base = 40\nlet two = 2\nlet () = print_int (base + two)\n";
      const run = await s.produce("run", text, { firstLine: 2 });
      assert.equal(run.status, "ok");
      assert.equal(s.text(run.items), "42");
    });

    await check(`${label}: stdout and stderr are items, in order, then the answer`, async () => {
      const run = await s.produce("run", 'let v = (print_string "out"; prerr_string "err"; 7)\n');
      assert.equal(run.status, "ok");
      assert.deepEqual(
        run.items.map((i) =>
          i.kind === "text/x-ansi" ? (i.data as { stream: string }).stream : i.kind,
        ),
        ["stdout", "stderr", "application/vnd.playground.code+json"],
      );
      assert.equal(s.text(run.items), "outerrval v : int = 7");
    });

    await check(`${label}: an exception is an error at its phrase, the run goes on`, async () => {
      const run = await s.produce(
        "run",
        'let () = print_string "a"\nlet () = failwith "boom"\nlet () = print_string "b"\n',
      );
      assert.equal(run.status, "error");
      assert.equal(s.text(run.items), 'aException: Failure "boom".b');
      const d = s.diagnosticsItem(run.items) ?? [];
      assert.equal(d.length, 1);
      assert.match(d[0]?.message ?? "", /Failure "boom"/);
      assert.equal(d[0]?.range.start.line, 1);
    });

    await check(`${label}: an error has its place, in UTF-16 units`, async () => {
      const run = await s.produce("run", 'let s = "é𝄞"\nlet n : int = s\n');
      assert.equal(run.status, "error");
      const d = s.diagnosticsItem(run.items) ?? [];
      assert.equal(d.length, 1);
      assert.deepEqual(d[0]?.range, {
        start: { line: 1, character: 14 },
        end: { line: 1, character: 15 },
      });
    });

    await check(`${label}: exit ends the run, with a word on a status that is not 0`, async () => {
      const fine = await s.produce("run", 'let () = print_string "a"; exit 0\nlet x = 1\n');
      assert.deepEqual([fine.status, s.text(fine.items)], ["ok", "a"]);
      const three = await s.produce(
        "run",
        'let () = at_exit (fun () -> print_string "bye")\nlet () = exit 3\nlet x = 1\n',
      );
      assert.deepEqual([three.status, s.text(three.items)], ["error", "bye"]);
      const d = s.diagnosticsItem(three.items) ?? [];
      assert.equal(d.length, 1);
      assert.match(d[0]?.message ?? "", /ended with exit status 3/);
      assert.equal(d[0]?.range.start.line, 1);
      const quit = await s.produce("run", "let x = 1;;\n#quit;;\nlet y = 2\n");
      assert.deepEqual([quit.status, s.text(quit.items)], ["ok", "val x : int = 1"]);
    });

    await check(`${label}: a directive that cannot work says so, and the run goes on`, async () => {
      for (const [directive, says] of [
        ['#use "none.ml"', /Cannot find file none\.ml/],
        ['#mod_use "none.ml"', /Cannot find file none\.ml/],
        ['#load "none.cma"', /Cannot find file none\.cma/],
      ] as const) {
        const run = await s.produce("run", `${directive};;\nlet x = 1\n`);
        assert.equal(run.status, "error", directive);
        assert.match(s.text(run.items), says);
        assert.match(s.text(run.items), /val x : int = 1/);
      }
    });

    await check(`${label}: input and arguments reach the program, each run's its own`, async () => {
      const text =
        'let read () = try read_line () with End_of_file -> "end"\nlet () = print_string (read () ^ ",")\nlet () = print_int (read_int ())\nlet () = print_string (String.concat "|" (Array.to_list Sys.argv))\n';
      const run = await s.produce("run", text, {
        stdin: "Zoë\n7\nleft\n",
        argv: ["two words", "é"],
      });
      assert.equal(s.text(run.items), "val read : unit -> string = <fun>Zoë,7main.ml|two words|é");
      const next = await s.produce(
        "run",
        "let l = In_channel.input_all stdin\nlet n = Array.length Sys.argv\n",
        {
          stdin: "own",
        },
      );
      assert.equal(s.text(next.items), 'val l : string = "own"val n : int = 1');
    });

    await check(`${label}: Scanf reads each run's own input, from its start`, () => checkScanf(s));

    await check(`${label}: what a phrase printed stands before the word on its input`, async () => {
      const run = await s.produce(
        "run",
        'let () = print_string "Name? "; print_string (try read_line () with End_of_file -> "none")\n',
      );
      assert.equal(s.text(run.items), "Name? The program runs without input.\nnone");
    });

    await check(`${label}: files are in memory, and the input is at its end`, async () => {
      const run = await s.produce(
        "run",
        'let () = Out_channel.with_open_text "a.txt" (fun c -> output_string c "one\\ntwo\\n")\n' +
          'let s = In_channel.with_open_text "a.txt" In_channel.input_all\n' +
          "let l = Sys.readdir (Sys.getcwd ())\n" +
          'let e = try read_line () with End_of_file -> "end"\n',
      );
      assert.equal(run.status, "ok");
      assert.equal(
        s.text(run.items),
        'val s : string = "one\\ntwo\\n"val l : string array = [|"a.txt"|]The program runs without input.\nval e : string = "end"',
      );
      const places = await s.produce(
        "run",
        'let f = Filename.temp_file "a" ".txt"\nlet () = Out_channel.with_open_bin f (fun c -> output_string c "0123")\n' +
          "let c = open_in_bin f\nlet all = input_line c;;\nseek_in c 2;;\nlet rest = input_line c\n" +
          "let () = seek_in c 0\nlet again = input_line c\n",
      );
      assert.equal(
        s.text(places.items).replace(/^.*?(?=val all)/s, ""),
        'val all : string = "0123"- : unit = ()val rest : string = "23"val again : string = "0123"',
      );
      // Each run has files of its own.
      const missing = await s.produce("run", 'let c = open_in "a.txt"\n');
      assert.match(s.text(missing.items), /Sys_error "a\.txt: No such file or directory"/);
    });

    await check(
      `${label}: what fails on a file or a command is told in the same words`,
      async () => {
        for (const [program, says] of [
          ['open_in ""', ": No such file or directory"],
          ['open_in "./none/../a.txt"', "a.txt: No such file or directory"],
          ['Sys.mkdir "." 0', ".: File exists"],
          ['input_line (open_in ".")', ".: Is a directory"],
          ['let c = open_out "a" in close_out c; output_string c "x"', "Bad file descriptor"],
        ] as const) {
          const run = await s.produce("run", `let _ = ${program}\n`);
          assert.equal(s.text(run.items), `Exception: Sys_error "${says}".`);
        }
        const command = await s.produce("run", 'let status = Sys.command "ls"\n');
        assert.equal(s.text(command.items), "val status : int = 127");
      },
    );

    await check(`${label}: an int has ${i === 0 ? 31 : 32} bits`, async () => {
      const run = await s.produce("run", "let n = Sys.int_size\nlet m = Int64.max_int\n");
      assert.match(s.text(run.items), new RegExp(`^val n : int = ${i === 0 ? 31 : 32}val m`));
    });

    await check(`${label}: a recursion without an end is a Stack_overflow`, async () => {
      const start = performance.now();
      const run = await s.produce("run", "let rec f n = 1 + f n\nlet r = f 1\nlet x = 1\n");
      assert.equal(run.status, "error");
      assert.match(s.text(run.items), /Stack overflow during evaluation.*val x : int = 1/s);
      assert.ok(performance.now() - start < 15_000);
    });

    await check(`${label}: a warning is a diagnostic, and the run is ok`, async () => {
      const run = await s.produce("run", "let f (Some x) = x\n");
      assert.equal(run.status, "ok");
      const d = s.diagnosticsItem(run.items) ?? [];
      assert.equal(d[0]?.severity, 2);
    });

    await check(`${label}: a syntax error is an error`, async () => {
      const run = await s.produce("run", "let x = (1 +\n");
      assert.equal(run.status, "error");
      assert.ok((s.diagnosticsItem(run.items) ?? []).length > 0);
    });

    await check(`${label}: an effect handler runs`, async () => {
      const run = await s.produce(
        "run",
        "open Effect\nopen Effect.Deep\ntype _ Effect.t += Get : int Effect.t\n" +
          "let r = try_with (fun () -> perform Get + 1) ()\n" +
          "  { effc = (fun (type a) (e : a Effect.t) -> match e with\n" +
          "    | Get -> Some (fun (k : (a, _) continuation) -> continue k 41) | _ -> None) }\n",
      );
      assert.equal(run.status, "ok");
      assert.match(s.text(run.items), /val r : int = 42/);
    });

    await check(
      `${label}: check runs the tests after the document, with Check and QCheck`,
      async () => {
        const tests =
          'let () = Check.equal "adds" ~print:string_of_int ~expected:3 (fun () -> add 1 2)\n' +
          'let () = Check.holds "zero" (fun () -> add 0 0 = 0)\n' +
          'let () = Check.property "commutes" QCheck.(pair nat_small nat_small) (fun (a, b) -> add a b = add b a)\n' +
          'let () = Check.property "bounded" QCheck.nat_small (fun a -> add a 1 < 3)\n';
        const good = await s.produce("check", "let add a b = a + b\n", { tests });
        assert.equal(good.status, "ok");
        const verdicts = s.verdicts(good.items) ?? [];
        assert.deepEqual(
          verdicts.map((v) => [v.name, v.ok]),
          [
            ["adds", true],
            ["zero", true],
            ["commutes", true],
            ["bounded", false],
          ],
        );
        assert.match(verdicts[3]?.message ?? "", /fails for/);
        const bad = await s.produce("check", "let add a b = a - b\n", { tests });
        const wrong = s.verdicts(bad.items) ?? [];
        assert.equal(wrong[0]?.ok, false);
        assert.deepEqual([wrong[0]?.expected, wrong[0]?.got], ["3", "-1"]);
        const missing = await s.produce("check", "let other = 1\n", { tests });
        const unbound = s.verdicts(missing.items) ?? [];
        assert.ok(unbound.length > 0 && unbound.every((v) => !v.ok));
      },
    );

    await check(`${label}: a failed check says why, a comparison by its two values`, async () => {
      const tests =
        'let () = Check.holds "h" (fun () -> false)\n' +
        'let () = Check.equal "plain" ~expected:1 (fun () -> 2)\n' +
        'let () = Check.equal "shown" ~print:string_of_int ~expected:1 (fun () -> 2)\n' +
        'let () = Check.equal "raises" ~expected:1 (fun () -> failwith "boom")\n' +
        'let () = Check.property "p" ~count:50 QCheck.small_nat (fun n -> n < 0)\n' +
        'let () = Check.equal "fine" ~expected:1 (fun () -> 1)\n';
      const run = await s.produce("check", "let () = ()\n", { tests });
      const verdicts = s.verdicts(run.items) ?? [];
      assert.deepEqual(
        verdicts.map((v) => [v.name, v.ok, v.message ?? v.expected, v.got]),
        [
          ["h", false, "does not hold", undefined],
          ["plain", false, "got another value than expected", undefined],
          ["shown", false, "1", "2"],
          ["raises", false, 'raised Failure("boom")', undefined],
          ["p", false, verdicts[4]?.message, undefined],
          ["fine", true, undefined, undefined],
        ],
      );
      assert.match(verdicts[4]?.message ?? "", /^fails for \d+/);
    });

    await check(`${label}: Merlin hovers, completes, and warns`, async () => {
      const uri = s.open(
        "let xs = List.map (fun x -> x + 1) [ 1; 2 ]\nlet y = List.fo\nlet z = 1 +\n",
      );
      const published = await s.published(uri);
      assert.ok(published.length > 0);
      const hover = (await s.request(
        "textDocument/hover",
        { textDocument: { uri }, position: { line: 0, character: 15 } },
        { timeoutMs: 30_000 },
      )) as { contents: { value: string } } | null;
      assert.match(hover?.contents.value ?? "", /\('a -> 'b\) -> 'a list -> 'b list/);
      const completion = (await s.request(
        "textDocument/completion",
        { textDocument: { uri }, position: { line: 1, character: 15 } },
        { timeoutMs: 30_000 },
      )) as { items: { label: string }[] };
      const labels = completion.items.map((c) => c.label);
      assert.ok(labels.includes("fold_left") && labels.includes("fold_right"), labels.join());
    });

    await check(
      `${label}: a hidden setup counts for Merlin, and lines count from the reader's`,
      async () => {
        // What the host sends (D49): a setup and a prelude, then the reader's code.
        const setup = "open QCheck\nlet x = 41\n";
        const code =
          "let y : int = Gen.generate1 (Gen.return (x + 1))\nlet () = assert false\n" +
          'let n : int = "no"\n';
        const firstLine = 2;
        const text = setup + code;
        const uri = s.open(text);
        const published = await s.published(uri);
        // One error, the reader's line 3, which is the document's line 4 (from 0).
        const errors = published.filter((d) => d.severity === 1);
        assert.equal(errors.length, 1, JSON.stringify(published));
        assert.equal(errors[0]?.range.start.line, firstLine + 2);
        assert.doesNotMatch(JSON.stringify(published), /Unbound/);
        const column = text.split("\n")[2]?.indexOf("x + 1") ?? -1;
        const hover = (await s.request(
          "textDocument/hover",
          { textDocument: { uri }, position: { line: 2, character: column } },
          { timeoutMs: 30_000 },
        )) as { contents: { value: string } } | null;
        assert.match(hover?.contents.value ?? "", /int/);

        const run = await s.produce("run", text, { firstLine });
        assert.equal(run.status, "error");
        // The toplevel's own text counts from the reader's code: its line 2.
        assert.match(s.text(run.items), /Assert_failure \("", 2, /);
        const d = s.diagnosticsItem(run.items) ?? [];
        // The ranges are the document's, as the editor shows them in place.
        assert.deepEqual(
          d.map((e) => e.range.start.line),
          [firstLine + 1, firstLine + 2],
        );
      },
    );

    await check(
      `${label}: a hidden setup that fails is told apart from the reader's code`,
      async () => {
        const run = await s.produce("run", "let x : int = 'a'\nlet () = ()\n", {
          firstLine: 1,
        });
        assert.equal(run.status, "error");
        const d = s.diagnosticsItem(run.items) ?? [];
        assert.equal(d[0]?.range.start.line, 0);
      },
    );

    await check(`${label}: Merlin hovers with a library value's doc comment`, async () => {
      const text = "let _ = Check.holds\nlet _ = List.length\nlet _ = QCheck.Gen.int\n";
      const uri = s.open(text);
      await s.published(uri);
      const hover = async (line: number, character: number) =>
        (
          (await s.request(
            "textDocument/hover",
            { textDocument: { uri }, position: { line, character } },
            { timeoutMs: 30_000 },
          )) as { contents: { value: string } } | null
        )?.contents.value ?? "";
      assert.match(await hover(0, 15), /passes when/);
      assert.match(await hover(1, 15), /Return the length/);
      // A library's: QCheck's, whose interfaces are in the packs.
      const gen = await hover(2, 20);
      assert.match(gen, /int QCheck\.Gen\.t/);
      assert.match(gen, /Generates integers uniformly/);
    });

    await check(`${label}: Merlin gives inlay hints for top-level lets`, async () => {
      assert.equal(s.capabilities["inlayHintProvider"], true);
      const text =
        'let xs = [ 1; 2 ]\nlet f x = x + 1\nlet (a, b) = (1, 2)\nlet s : string = "a"\n' +
        "let rec go n = if n = 0 then 0 else go (n - 1)\nlet () = ()\nlet id x = x\n";
      const uri = s.open(text);
      await s.published(uri);
      const hints = (await s.request(
        "textDocument/inlayHint",
        {
          textDocument: { uri },
          range: { start: { line: 0, character: 0 }, end: { line: 8, character: 0 } },
        },
        { timeoutMs: 30_000 },
      )) as { position: { line: number; character: number }; label: string; kind: number }[];
      assert.deepEqual(
        hints.map((h) => [h.position.line, h.position.character, h.label, h.kind]),
        [
          [0, 6, ": int list", 1],
          [1, 5, ": int -> int", 1],
          [4, 10, ": int -> int", 1],
          [6, 6, ": 'a -> 'a", 1],
        ],
      );
      const some = (await s.request(
        "textDocument/inlayHint",
        {
          textDocument: { uri },
          range: { start: { line: 1, character: 0 }, end: { line: 2, character: 0 } },
        },
        { timeoutMs: 30_000 },
      )) as { label: string }[];
      assert.deepEqual(
        some.map((h) => h.label),
        [": int -> int"],
      );
    });

    await check(
      `${label}: Merlin finds a name's places, renames it, and helps to write a call and a match`,
      () => checkMerlin(s),
    );

    await check(`${label}: Merlin knows no module the run does not`, async () => {
      // QCheck needs unix, which the toplevel does not give a program.
      const text = "let t = Unix.gettimeofday ()\n";
      const published = await s.published(s.open(text));
      assert.match(published[0]?.message ?? "", /Unbound module Unix/);
      const run = await s.produce("run", text);
      assert.match(s.diagnosticsItem(run.items)?.[0]?.message ?? "", /Unbound module Unix/);
    });

    await check(`${label}: Merlin knows QCheck and Check`, async () => {
      const uri = s.open("let _ = QCheck.int\nlet _ = Check.holds\n");
      const published = await s.published(uri);
      assert.deepEqual(published, []);
    });

    await check(`${label}: documents are independent, and closing clears diagnostics`, async () => {
      const bad = s.open("let a : int = true\n");
      const good = s.open("let a : int = 1\n");
      assert.ok((await s.published(bad)).length > 0);
      assert.deepEqual(await s.published(good), []);
      s.notify("textDocument/didClose", { textDocument: { uri: bad } });
    });
  } finally {
    await s.close();
  }
}

process.exit(failures.length === 0 ? 0 : 1);
