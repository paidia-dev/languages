import { describe, expect, it } from "vitest";
import type { ForkDiagnostic } from "./compiler.ts";
import { documentDiagnostics, MAIN, thrownText, toLsp, unlinked } from "./sources.ts";

const diagnostic = (d: Partial<ForkDiagnostic>): ForkDiagnostic => ({
  severity: "error",
  message: "Found: String, Required: Int",
  rendered: "",
  file: MAIN,
  line: 1,
  column: 15,
  endLine: 1,
  endColumn: 20,
  code: null,
  ...d,
});

describe("toLsp", () => {
  it("keeps the fork's positions, which count from 0 as LSP's do", () => {
    expect(toLsp(diagnostic({ code: "E007" }))).toEqual({
      range: { start: { line: 1, character: 15 }, end: { line: 1, character: 20 } },
      severity: 1,
      source: "scala",
      message: "Found: String, Required: Int",
      code: "E007",
    });
  });

  it("makes a warning severity 2, and an unknown place the start", () => {
    const d = toLsp(
      diagnostic({ severity: "warning", line: null, column: null, endLine: null, endColumn: null }),
    );
    expect(d.severity).toBe(2);
    expect(d.range).toEqual({ start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
  });
});

describe("documentDiagnostics", () => {
  it("places another file's diagnostic at the start, naming its file and line", () => {
    const [d] = documentDiagnostics([diagnostic({ file: "Own.scala", line: 2 })]);
    expect(d?.range.start).toEqual({ line: 0, character: 0 });
    expect(d?.message).toBe("Own.scala:3: Found: String, Required: Int");
  });

  it("keeps the document's own where they are", () => {
    const [d] = documentDiagnostics([diagnostic({})]);
    expect(d?.range.start).toEqual({ line: 1, character: 15 });
  });
});

it("words the browser's own errors as the JVM does", () => {
  for (const said of [
    "RangeError: Maximum call stack size exceeded",
    "InternalError: too much recursion",
  ])
    expect(thrownText(said)).toBe("java.lang.StackOverflowError");
  // The program's own, by a name that the browser has too.
  expect(thrownText("TypeError: value null here")).toBe("TypeError: value null here");
});

it("names what the linker misses once, where the program names it", () => {
  const errors = [
    "Referring to non-existent method static java.time.LocalDate.now()java.time.LocalDate",
    "  called from Main$package$.run()void",
    "Referring to non-existent class java.time.LocalDate",
  ];
  const found = unlinked(errors, "val x = 1\nval d = java.time.LocalDate.now()\n");
  expect(found.map((d) => [d.range.start, d.message])).toEqual([
    [
      { line: 1, character: 18 },
      "This playground does not have java.time.LocalDate: of Java's library it has the part that Scala.js has.",
    ],
  ]);
});

it("names what is missing by the constructor's class, and by the library's method that needs it", () => {
  const program = `val a = String.join(",", "b")
val t = new Thread(() => ())
t.join(); java.util.UUID.randomUUID()`;
  const errors = [
    "Referring to non-existent method constructor java.lang.Thread.<init>(java.lang.Runnable)void",
    "  called from Main$package$.r()void",
    "  called from static r.main([java.lang.String)void",
    "  called from core module module initializers",
    "Referring to non-existent method java.lang.Thread.join()void",
    "  dispatched from java.lang.Thread.join()void",
    "  called from Main$package$.r()void",
    "Referring to non-existent class java.security.SecureRandom",
    "  called from private java.util.UUID$.csprng()java.util.Random",
    "  called from static java.util.UUID.randomUUID()java.util.UUID",
    "  called from Main$package$.r()void",
    "Referring to non-existent method constructor java.security.SecureRandom.<init>()void",
    "  called from private java.util.UUID$.csprng()java.util.Random",
  ];
  const part = ": of Java's library it has the part that Scala.js has.";
  expect(unlinked(errors, program).map((d) => [d.range.start, d.message])).toEqual([
    [
      { line: 1, character: 12 },
      `This playground does not have this constructor of java.lang.Thread${part}`,
    ],
    [{ line: 2, character: 2 }, `This playground does not have java.lang.Thread.join${part}`],
    [
      { line: 2, character: 25 },
      `This playground does not have java.security.SecureRandom, which java.util.UUID.randomUUID needs${part}`,
    ],
  ]);
});
