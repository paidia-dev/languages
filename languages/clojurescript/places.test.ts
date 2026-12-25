import { expect, test } from "vitest";
import { diagnostic, locals, nameAt, report, told } from "./places.ts";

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

const mark = { severity: "error", message: "m" } as const;

test("a problem marks the name it is about", () => {
  const marked = (text: string, line: number, column: number, hidden = 0) => {
    const found = diagnostic({ ...mark, line, column }, text, hidden);
    if (!found) return null;
    const { start, end } = found.range;
    return text.split("\n")[start.line]?.slice(start.character, end.character);
  };
  expect(marked("(println (foo 1))", 1, 10)).toBe("(foo");
  expect(marked("(println foo)", 1, 10)).toBe("foo");
  expect(marked("(defn f [x)", 1, 11)).toBe(")");
  // Two lines before the reader's first: they have no marks.
  expect(marked("(a)\n(b)\n(c)", 1, 1, 2)).toBe("(c");
  expect(marked("(a)\n(b)\n(c)", 0, 1, 2)).toBeNull();
  expect(diagnostic({ ...mark, file: "setup.cljs", line: 9, column: 9 }, "a")).toBeNull();
});

test("a report has the place, the data, the calls, a deep recursion shortened, and the causes", () => {
  const call = (line: number, name: string | null = null) => ({
    name,
    file: "main.cljs",
    line,
    column: 1,
  });
  const error = { message: "bad", file: "main.cljs", line: 1, column: 2, data: "{:a 1}" };
  // One call is the error's place.
  expect(report({ ...error, calls: [call(1)] }, 0)).toBe("main.cljs:1:2: bad\n{:a 1}\n");
  expect(report({ ...error, calls: [call(1, "a/f"), call(4)] }, 0)).toBe(
    "main.cljs:1:2: bad\n{:a 1}\n  at a/f (main.cljs:1:1)\n  at main.cljs:4:1\n",
  );
  // A chain of causes, each with its place and its data.
  const causes = [
    { message: "inner", file: "main.cljs", line: 3, column: 1, data: "{:b 2}" },
    { message: "TypeError: first" },
  ];
  expect(report({ ...error, calls: [call(1)], causes }, 0)).toBe(
    "main.cljs:1:2: bad\n{:a 1}\ncaused by main.cljs:3:1: inner\n{:b 2}\ncaused by TypeError: first\n",
  );
  const calls = Array.from({ length: 40 }, (_, i) => call(i + 1, "a/f"));
  const lines = report({ ...error, calls }, 0)
    .trimEnd()
    .split("\n");
  expect(lines).toHaveLength(2 + 12);
  expect(lines.at(-1)).toBe("  at a/f (main.cljs:40:1)");
  expect(lines).toContain("  …");
});

test("a place in the hidden lines is one of the setup, counted from its start", () => {
  const warning = { severity: "warning", message: "m", column: 3 } as const;
  expect(told({ ...warning, line: 1 }, 2)).toBe("main.cljs:1:3: warning: m\n");
  expect(told({ ...warning, line: 0 }, 2)).toBe("setup.cljs:2:3: warning: m\n");
  expect(told({ ...warning, line: -1 }, 2)).toBe("setup.cljs:1:3: warning: m\n");
  expect(told({ ...warning, file: "setup.cljs", line: 4 }, 0)).toBe("setup.cljs:4:3: warning: m\n");
  expect(told({ severity: "error", message: "m" }, 0)).toBe("m\n");
});

test("the names that the forms around a place bind", () => {
  /** The cursor is at the `|`. */
  const at = (marked: string) => {
    const before = marked.slice(0, marked.indexOf("|")).split("\n");
    const position = { line: before.length - 1, character: before.at(-1)?.length ?? 0 };
    return [...locals(marked.replace("|", ""), position)].join(" ");
  };
  expect(at("(let [name 1 [a {:keys [b]}] (f name)] (|))")).toBe("name a b");
  expect(at("(let [a 1] a) (|)")).toBe("");
  expect(at("(let [xs (map f |ys)] xs)")).toBe("xs");
  expect(at('(defn ^:async f "doc" [^js x & more]\n  (for [y x :let [z (g y)] :when z] |))')).toBe(
    "x more y z",
  );
  expect(at("(fn ([a] 1) ([b #_c d] |))")).toBe("b d");
  expect(at("(reify P (area [this] (try 1 (catch :default e (|)))))")).toBe("this e");
  expect(at("(ns a (:require [b :refer [c]]) |) (binding [*out* x] |)")).toBe("");
});
