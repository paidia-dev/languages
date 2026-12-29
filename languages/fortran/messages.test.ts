import { expect, test } from "vitest";
import { Source } from "../cc/source.ts";
import { diagnostics, linkerSaid, messages, said, Stderr } from "./messages.ts";
import { sourceOf } from "./source.ts";

const URI = "playground:///a.f90";
const TEXT = `program p
  real :: a(3)
  a(4) = 1; i = 2**31
end program`;
const SAID = `error: Semantic errors in /main.f90
/main.f90:3:3: error: subscript 4 is greater than upper bound 3 for dimension 1 of array
    a(4) = 1; i = 2**31
    ^^^^
/main.f90:2:11: Declaration of 'a'
    real :: a(3)
            ^
/main.f90:3:17: warning: INTEGER(4) power overflowed [-Wfolding-exception]
    a(4) = 1; i = 2**31
                  ^^^^^
`;
const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
});

test("each message has its place, its underline's length and its notes", () => {
  const source = sourceOf(TEXT);
  const found = messages(SAID, source);
  expect(diagnostics(found, URI)).toEqual([
    {
      range: range(2, 2, 6),
      severity: 1,
      source: "flang",
      message: "subscript 4 is greater than upper bound 3 for dimension 1 of array",
      relatedInformation: [
        { location: { uri: URI, range: range(1, 10, 11) }, message: "Declaration of 'a'" },
      ],
    },
    {
      range: range(2, 16, 21),
      severity: 2,
      source: "flang",
      message: "INTEGER(4) power overflowed",
      relatedInformation: [],
      code: "-Wfolding-exception",
    },
  ]);
  // The page shows Flang's own text, without its heading and the root of its file system.
  expect(found.map((m) => m.text).join("")).toBe(
    SAID.split("\n").slice(1).join("\n").replaceAll("/main", "main"),
  );
});

test("what a syntax error is in is no note, and colours stay", () => {
  const text = `\x1b[1merror: \x1b[0mCould not parse /main.f90
\x1b[1m/main.f90:1:1: \x1b[31merror: \x1b[0mexpected end
  x
  ^
/main.f90:1:1: in the context: main program
  x
  ^
`;
  const [error, ...others] = messages(text, sourceOf("x"));
  expect(others).toEqual([]);
  expect(error?.notes).toEqual([]);
  expect(error?.text).toBe(text.split("\n").slice(1).join("\n").replaceAll("/main", "main"));
});

test("a place in the hidden lines is theirs", () => {
  const names = { main: "main.f90", hidden: "hidden lines" };
  const source = new Source(names, "x\ny", 1);
  const all = "/other.f90:1:1: error: a\n/hidden lines:1:1: error: b\n/main.f90:1:1: error: c";
  expect(messages(all, source).map((m) => m.range?.start.line)).toEqual([undefined, 0, 1]);
});

test("what Flang has not got yet is said in plain words", () => {
  const ran = (stderr: string, stopped = "Flang stopped: RuntimeError: unreachable") =>
    said(
      { ok: false, stdout: "", stderr: `${stderr}error: ${stopped}\n`, stopped },
      sourceOf(TEXT),
    );
  const types = ran(
    'error: loc("/main.f90":2:3): /src/ConvertType.cpp:470: not yet implemented: parameterized derived types\nLLVM ERROR: aborting\n',
  );
  expect(types).toHaveLength(1);
  expect(types[0]).toMatchObject({
    text: "main.f90:2:3: error: Flang cannot compile this yet: parameterized derived types\n",
    range: { start: { line: 1, character: 2 } },
  });
  const images = ran(
    `error: loc("/main.f90":1:1): Not yet implemented: Multi-image features are experimental and are disabled by default, use '-fcoarray' to enable.\n`,
  );
  expect(images[0]?.message).toBe(
    "Flang cannot compile this yet: coarrays and what else needs several images",
  );
  const half = ran(
    'loc("/main.f90":3:3): error: /src/Utils.h:130: not yet implemented: intrinsic: REAL(KIND=2) in SUM\n',
  );
  expect(half[0]?.text).toBe(
    "main.f90:3:3: error: Flang cannot compile this yet: intrinsic: REAL(KIND=2) in SUM\n",
  );
  const none = ran(
    "LLVM ERROR: Cannot select: 0x1: bf16 = fp_round 0x2\n  0x2: f32,ch = CALL\nIn function: f\n",
  );
  expect(none.map((m) => m.message)).toEqual([
    "Flang cannot compile this program: LLVM ERROR: Cannot select: 0x1: bf16 = fp_round 0x2",
  ]);
  const deep = "the code is nested too deeply for Flang in this browser";
  expect(ran("", deep).map((m) => m.message)).toEqual([deep]);
  expect(ran("LLVM ERROR: no\n")[0]?.message).toBe(
    "Flang cannot compile this program: LLVM ERROR: no",
  );
});

test("lld's errors are about the reader's program", () => {
  const ir = `define void @_QQmain() !dbg !3 {
  call void @nope_(), !dbg !4
}
!1 = !DIFile(filename: "main.f90", directory: "/")
!3 = distinct !DISubprogram(name: "p", file: !1, line: 1)
!4 = !DILocation(line: 3, column: 13, scope: !3)`;
  const undefinedOf = (name: string) =>
    `wasm-ld: error: main.o: undefined symbol: ${name}\nwasm-ld: error: main.o: undefined symbol: ${name}\n`;
  const [nope, ...others] = linkerSaid(undefinedOf("nope_"), ir, sourceOf(TEXT));
  expect(others).toEqual([]);
  expect(nope?.text).toBe(
    "main.f90:3:13: error: the program uses `nope`, and nothing here defines it\n",
  );
  expect(nope?.range).toEqual(range(2, 12, 13));
  const words = (name: string) => linkerSaid(undefinedOf(name), "", sourceOf(TEXT))[0]?.message;
  expect(words("main")).toContain("no main program");
  expect(words("_FortranAExecuteCommandLine")).toContain("cannot run commands");
  expect(words("_FortranAOther")).toBe("Flang's runtime has no `Other` here");
});

test("the runtime's error stands after what the program wrote, with its line", () => {
  const shown: string[] = [];
  const errors = new Stderr((text) => shown.push(text));
  for (const text of [
    "mine\nfa",
    "r\n",
    "\nfatal ",
    "Fortran runtime error",
    "(/main.f90:3): index",
    " 4\n",
  ])
    errors.write(text);
  expect(errors.end(sourceOf(TEXT))).toEqual({
    kind: "text/x-ansi",
    data: { stream: "stderr", text: "fatal Fortran runtime error(main.f90:3): index 4\n" },
    source: range(2, 2, 21),
  });
  expect(shown.join("")).toBe("mine\nfar\n");
  const each = new Stderr((text) => shown.push(text));
  shown.length = 0;
  each.write("one\n");
  expect(shown).toEqual(["one\n"]);
  shown.length = 0;
  const stop = new Stderr((text) => shown.push(text));
  stop.write("Fortran STOP: code 3\n");
  expect(stop.end(sourceOf(TEXT))).toBeUndefined();
  expect(stop.saysWhy).toBe(true);
  expect(shown.join("")).toBe("Fortran STOP: code 3\n");
});

test("what the parser expects at one place is one problem in the editor", () => {
  const source = sourceOf(TEXT);
  const expected = (what: string, column = 3) =>
    `/main.f90:3:${column}: error: expected ${what}\n    a(4) = 1; i = 2**31\n    ^\n`;
  const text = `error: Could not parse /main.f90\n${expected("'=>'")}${expected("'('")}${expected("'='")}${expected("':'", 9)}`;
  const found = messages(text, source);
  expect(found).toHaveLength(4);
  expect(diagnostics(found, URI).map(({ message }) => message)).toEqual([
    "expected '=>', '(' or '='",
    "expected ':'",
  ]);
});
