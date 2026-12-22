import { describe, expect, it } from "vitest";
import { whyStopped } from "./compiler.ts";
import { died, OUT_OF_MEMORY, TOO_DEEP, uncaught } from "./messages.ts";

const TRACE = `Unhandled exception. System.InvalidOperationException: Sequence contains no elements
 ---> System.Exception: inner
   at Shop.Inner() in Program.cs:line 9
   --- End of inner exception stack trace ---
   at System.Linq.ThrowHelper.ThrowNoElementsException()
   at Program.<Main>$(String[] args) in Program.cs:line 2
`;

describe("uncaught", () => {
  it("places the message at the innermost line of the document, after the hidden ones", () => {
    const text = "hidden\nint[] none = [];\n  none.First();  \n";
    expect(uncaught(TRACE.replace("line 9", "line 2"), text, 1)).toEqual({
      range: { start: { line: 2, character: 2 }, end: { line: 2, character: 15 } },
      severity: 1,
      message:
        "System.InvalidOperationException: Sequence contains no elements\n ---> System.Exception: inner",
    });
  });
  it("says nothing without a line of the document", () => {
    expect(uncaught("Unhandled exception. System.Exception: x\n", "x", 0)).toBeUndefined();
    expect(uncaught(TRACE, "one line", 0)).toBeUndefined();
    expect(
      uncaught("Unhandled exception. X: y\n   at A() in hidden code:line 1\n", "x", 0),
    ).toBeUndefined();
    expect(uncaught("the program's own words", "x", 0)).toBeUndefined();
  });
});

describe("died", () => {
  const words =
    "Unhandled Exception:\nSystem.StackOverflowException: too deep\n" +
    "at Program:F (int) [0x00001] in <0a1b>:0 \n".repeat(12);
  it("says that the stack is full, with its innermost frames", () => {
    const said = died(new Error("exit"), words, 0);
    expect(said.startsWith(TOO_DEEP)).toBe(true);
    expect(said.match(/^ {3}at Program:F\(int\)$/gm)).toHaveLength(10);
    expect(said.endsWith("   ...\n")).toBe(true);
    expect(died(new RangeError("Maximum call stack size exceeded"), "", 0)).toBe(TOO_DEEP);
  });
  it("says that the memory is full, or the runtime's own words", () => {
    expect(died(new Error("x"), words, 2 ** 31)).toBe(OUT_OF_MEMORY);
    expect(died(new Error("why"), "", 0)).toBe("The .NET runtime stopped: why\n");
  });
});

describe("whyStopped", () => {
  it("names the stack, the memory or the error", () => {
    expect(whyStopped(new RangeError("x"), "")).toMatch(/nested too deeply/);
    expect(whyStopped(new Error("exit 1"), "System.StackOverflowException")).toMatch(/nested/);
    expect(whyStopped(new Error("Out of memory"), "")).toMatch(/too large/);
    expect(whyStopped(new Error("odd"), "")).toBe(
      "The compiler stopped on this program: Error: odd",
    );
  });
});
