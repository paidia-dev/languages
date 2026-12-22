import { expect, test } from "vitest";
import { diagnostic, nameAt, report } from "./places.ts";

const at = (text: string, character: number, line = 0) => nameAt(text, { line, character })?.name;

test("the name at the cursor, and none in a string, a comment or a character", () => {
  expect(at("(str/join x)", 3)).toBe("str/join");
  expect(at("(str/join x)", 9)).toBe("str/join");
  expect(at("[a,b]", 3)).toBe("b");
  expect(at("(#'swap! 'x)", 4)).toBe("swap!");
  expect(at("(f 'x')", 5)).toBe("x'");
  expect(at('(f "map \\" map" 1)', 6)).toBeUndefined();
  expect(at('(f "map \\" map" 1)', 12)).toBeUndefined();
  expect(at("(f) ; map", 8)).toBeUndefined();
  expect(at("(f \\newline)", 8)).toBeUndefined();
  expect(at("(f)", 0)).toBeUndefined();
  expect(nameAt("(a\n  bc)", { line: 1, character: 3 })).toEqual({ name: "bc", start: 2, end: 4 });
});

test("an error marks the name it is about", () => {
  const range = (text: string, line: number, column: number) => {
    const { start, end } = diagnostic({ message: "", line, column, calls: [] }, text).range;
    return text.split("\n")[start.line]?.slice(start.character, end.character);
  };
  expect(range("(println (foo 1))", 1, 10)).toBe("(foo");
  expect(range("(println foo)", 1, 10)).toBe("foo");
  expect(range("(defn f [x)", 1, 11)).toBe(")");
  expect(
    diagnostic({ message: "m", file: "setup.clj", line: 9, column: 9, calls: [] }, "a").range,
  ).toEqual({
    start: { line: 0, character: 0 },
    end: { line: 0, character: 1 },
  });
});

test("a report has the place, the data and the calls, a deep recursion shortened", () => {
  const call = (line: number) => ({ name: "user/f", file: "main.clj", line, column: 1 });
  const error = { message: "bad", file: "main.clj", line: 1, column: 2, data: "{:a 1}" };
  const text = "(defn f [n] (g n))\n(f 1)";
  // The definition is not a call, and one call is the error's place.
  expect(report({ ...error, calls: [call(1), call(2)] }, text)).toBe("main.clj:1:2: bad\n{:a 1}\n");
  const calls = Array.from({ length: 40 }, (_, i) => call(i + 1));
  const lines = report({ ...error, calls }, "")
    .trimEnd()
    .split("\n");
  expect(lines).toHaveLength(2 + 12);
  expect(lines.at(-1)).toBe("  at user/f (main.clj:40:1)");
  expect(lines).toContain("  …");
});
