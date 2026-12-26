/**
 * What a session of the OCaml and OxCaml packages keeps, and what it keeps apart (docs/plan.md
 * L66), in both toplevel variants, under Node. Nix's `ocaml-session` and `oxcaml-session` run it:
 *
 *   node languages/ocaml/session.check.ts <built package>
 */
import { type Shown, startSessions } from "../sessions.ts";
import { loadPackage } from "./harness.ts";

const { packageDir, manifest } = await loadPackage(process.argv[2], "session.check.ts");

let good = true;
const count = Math.max(...manifest.workers.map((w) => w.variants.length));
for (let variant = 0; variant < count; variant++) {
  console.log(`variant ${variant}`);
  const { pkg, run, cells, expect, level, close } = await startSessions(packageDir, variant);

  await cells(
    "a cell sees what the ones before it define",
    [
      ["a", "let r = ref 2\nmodule M = struct let twice n = 2 * n end\nexception Odd of int\n"],
      ["a", "class c = object method m = M.twice !r end\nlet f () = (new c)#m\n"],
      ["a", "r := 5;;\nf ()\n"],
    ],
    "- : unit = ()- : int = 10",
  );
  // The same names in another session, and in none: the toplevel has one table of values.
  const NAMES =
    'let r = "other"\nmodule M = struct let twice s = s ^ s end\nexception Odd of string\nlet f () = M.twice r\n';
  await cells(
    "another session has its own of the same names",
    [
      ["b", NAMES],
      [undefined, NAMES],
      ["b", "f ()\n"],
    ],
    '- : string = "otherother"',
  );
  await cells(
    "and the first keeps its own",
    [["a", "(!r, f (), M.twice 4);;\nraise (Odd 3)\n"]],
    "- : int * int * int = (5, 10, 8)Exception: Odd 3.",
    "error",
  );
  const unbound: Shown[] = [];
  for (const session of [undefined, "c"]) unbound.push(await run(session, "f ()\n"));
  expect(
    "a run without a session, and a new session, see neither",
    unbound.every(
      (s) => s.status === "error" && /Unbound value f/.test(s.diagnostics[0]?.message ?? ""),
    ),
    unbound,
  );
  await cells(
    "a cell run again works on what is there; a redefinition is for what comes after it",
    [
      ["again", "let n = 1\nlet get () = n\nlet count = ref 0\n"],
      ["again", "let n = n + 1\nlet () = incr count\n"],
      ["again", "let n = n + 1\nlet () = incr count\n"],
      ["again", "(n, get (), !count)\n"],
    ],
    "- : int * int * int = (3, 1, 2)",
  );
  await cells(
    "weak type variables keep their names in a session, and begin at 1 in each",
    [
      ["weak", "let u = ref []\n"],
      ["weak", "let v = ref []\n"],
      ["other", "let w = ref []\n"],
      ["weak", "(u, v)\n"],
    ],
    "- : '_weak1 list ref * '_weak2 list ref = ({contents = []}, {contents = []})",
  );

  // What fails in `at_exit` leaves text in the channel, which the end of the other session's cell
  // writes.
  const OPEN = 'let oc = open_out "log.txt"\n';
  await cells(
    "a channel stays open from cell to cell, and writes to its own session's file",
    [
      ["files", OPEN],
      ["others", OPEN],
      ["files", 'let () = output_string oc "one,"; flush oc\n'],
      ["files", 'let () = at_exit (fun () -> failwith "late"); output_string oc "two"\n'],
      ["others", 'let () = output_string oc "other"\n'],
      [undefined, OPEN],
      ["others", 'In_channel.with_open_bin "log.txt" In_channel.input_all\n'],
      ["files", 'In_channel.with_open_bin "log.txt" In_channel.input_all\n'],
    ],
    '- : string = "one,two"',
  );
  await cells(
    "and the other session's file has only what it wrote",
    [["others", 'In_channel.with_open_bin "log.txt" In_channel.input_all\n']],
    '- : string = "other"',
  );

  // A directive ends a structure, which OxCaml runs whole or not at all.
  const failing = await run("a", 'let kept = 5;;\n#labels true;;\nlet lost : int = "x"\n');
  await run("a", 'let () = r := 7; failwith "boom"\n');
  const after = await run("a", "(kept, !r)\n");
  expect(
    "an error leaves what the cell did before it",
    failing.status === "error" &&
      failing.diagnostics[0]?.range.start.line === 2 &&
      after.text === "- : int * int = (5, 7)",
    [failing, after],
  );

  const SHOWS = "let x = 3\nlet l = [1; 2; 3; 4]\n";
  await run(
    "shows",
    'let show f n = Format.fprintf f "<%d>" n;;\n#install_printer show;;\n#print_length 3;;\nlet show = ()\n',
  );
  const plain = [await run(undefined, SHOWS), await run("a", SHOWS)];
  const shows = await run("shows", SHOWS);
  // OxCaml answers a structure as one, a line for each definition.
  const answers = ({ text }: Shown) => text.replaceAll("\n", "");
  expect(
    "a printer and the settings of directives stay in their session",
    answers(shows) === "val x : int = <3>val l : int list = [<1>; <2>; ...]" &&
      plain.every((s) => answers(s) === "val x : int = 3val l : int list = [1; 2; 3; 4]"),
    [shows, plain],
  );
  await cells(
    "a printer that was removed stays so",
    [
      ["shows", 'let show f n = Format.fprintf f "(%d)" n;;\n#install_printer show;;\n'],
      ["shows", "#remove_printer show;;\n"],
      ["shows", "let x = 3\n"],
    ],
    "val x : int = <3>",
  );

  const hidden = await run("hidden", "let base = 40\nlet two = 2\n;;\nbase + two\n", {}, {}, 3);
  // In a session the page sends the text that it has not run yet.
  const uri = pkg.open("let left = out\nlet y = base + 1;;\ny + nope\n");
  const document = await run("hidden", "", {
    textDocument: { uri, text: "let y = base + 1;;\ny + nope\n", firstLine: 0 },
  });
  expect(
    "the hidden parts run first; a cell runs only the text it is sent",
    hidden.text === "- : int = 42" &&
      document.text === "val y : int = 41" &&
      document.diagnostics.length === 1 &&
      document.diagnostics[0]?.range.start.line === 1 &&
      document.diagnostics[0].message.includes("Unbound value nope"),
    [hidden, document],
  );

  const checked = pkg.open("let checked = 1\nlet r = ()\n");
  const verdict = await pkg.produce({
    output: "check",
    textDocument: { uri: checked },
    trigger: "run",
    tests: 'let () = Check.holds "one" (fun () -> checked = 1)\n',
  });
  const untouched = await run("a", "!r\n");
  expect(
    "a check leaves the sessions as they are",
    verdict.status === "ok" &&
      JSON.stringify(verdict.items).includes('"ok":true') &&
      untouched.text === "- : int = 7",
    [verdict, untouched],
  );

  for (const [name, forget] of [
    ["reset", () => pkg.request("playground/reset", { session: "a" })],
    ["release", async () => pkg.notify("playground/release", { refs: [], sessions: ["a"] })],
  ] as const) {
    await run("a", "let gone = 1\n");
    await run("kept", "let r = 2\n");
    await forget();
    const gone = await run("a", "gone\n");
    const other = await run("kept", "r\n");
    expect(
      `${name} forgets the session it names`,
      gone.status === "error" && other.text === "- : int = 2",
      [gone, other],
    );
  }

  // Eight megabytes each: held by a function; without a session by a module, which in a session the
  // toplevel keeps when a cell defines another of the same name.
  const HOLDS = "let f = let big = Array.make 2_000_000 0 in fun () -> Array.length big";
  const LAST = /- : int = 2000000$/;
  await level("a cell", "many", `${HOLDS};;\nf ()\n`, LAST, 8);
  await level("a program", undefined, `module M = struct ${HOLDS} end;;\nM.f ()\n`, LAST, 8);

  // A Stop that the program ends within a second leaves the worker; what ends the worker, a longer
  // one, a time limit, a crash, ends its sessions.
  const spin = (seconds: number) =>
    `let now = Sys.time ()\nlet () = while Sys.time () -. now < ${seconds.toFixed(1)} do () done\n`;
  for (const [name, code, status, timeoutMs, stays] of [
    ["a Stop that the cell ends soon after", spin(0.4), "AbortError", 60_000, true],
    ["a Stop of a cell that goes on", spin(60), "AbortError", 60_000, false],
    ["a cell past its time limit", spin(60), "timeout", 1500, false],
  ] as const) {
    const { restarts } = pkg;
    await run("lost", "let r = 1\n");
    const stop = new AbortController();
    const ended = run("lost", code, {}, { timeoutMs, signal: stop.signal });
    if (status === "AbortError") setTimeout(() => stop.abort(), 200);
    const shown = await ended;
    const next = await run("lost", "r\n");
    expect(
      `after ${name} the session ${stays ? "is as it was" : "starts anew"}`,
      shown.status === status &&
        next.text === (stays ? "- : int = 1" : "") &&
        pkg.restarts > restarts === !stays,
      [shown, next, pkg.restarts],
    );
  }
  if (!(await close())) good = false;
}
process.exit(good ? 0 : 1);
