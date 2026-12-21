import { expect, test } from "vitest";
import type { Declared } from "./engine.ts";
import { completion, hover, type Reference, tokenAt } from "./names.ts";

const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
const names: Declared[] = [
  { name: "Math", kind: "sort", signature: null, form: "(sort Math)", range },
  { name: "Num", kind: "constructor", signature: "(Num i64) -> Math", form: "(Num i64)", range },
  { name: "$one", kind: "global", signature: "$one : Math", form: "(let $one (Num 1))", range },
];
const reference: Reference = {
  commands: { sort: "Declares a sort." },
  primitives: { "/": ["(/ i64 i64) -?> i64"], constructor: [] },
  options: [":when"],
};
const at = (text: string, character: number) => tokenAt(text, { line: 0, character });

test("finds the name at a place, outside comments and strings", () => {
  expect(at("(set-of $one)", 3)).toEqual({ text: "set-of", start: 1, end: 7, head: true });
  expect(at("(set-of $one)", 12)).toEqual({ text: "$one", start: 8, end: 12, head: false });
  expect(at('(f "a b") ; c', 5)).toBeNull();
  expect(at('(f "a b") ; c', 12)).toBeNull();
  expect(at("(f  )", 3)).toBeNull();
});

test("shows the document's names before egglog's", () => {
  const show = (text: string) => {
    const token = at(text, 1);
    return token && hover(token, names, reference);
  };
  expect(show("(Num 1)")).toBe("```egglog\n(Num i64) -> Math\n```");
  expect(show("$one")).toContain("$one : Math\n```\n\n```egglog\n(let $one (Num 1))");
  expect(show("(sort A)")).toBe("Declares a sort.");
  expect(show("(/ 1 2)")).toContain("there is no value");
  expect(show("(toString 1)")).toBeNull();
});

test("offers what can stand at the place", () => {
  const labels = (text: string) => {
    const token = at(text, text.length);
    return token && completion(token, 0, names, reference).map((i) => i.label);
  };
  expect(labels("(N")).toEqual(["Num", "sort", "/", "constructor"]);
  expect(labels("(f $o")).toEqual(["Math", "$one"]);
  expect(labels("(rule :w")).toEqual([":when"]);
});
