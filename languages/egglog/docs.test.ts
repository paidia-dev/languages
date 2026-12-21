import { expect, test } from "vitest";
import { entries, itemComment, options, primitives, variants } from "./docs.ts";

test("reads the comment above each variant, and ends a program that was left open", () => {
  const source = [
    "pub enum Command {",
    "    /// Declares a [`Sort`](crate::Sort).",
    "    /// ```text",
    "    /// (sort A)",
    "    ///",
    "    /// More.",
    "    Sort { name: String },",
    "    /// A rule.",
    "    Rule(Span),",
    "    Silent,",
    "}",
    "    /// Not this.",
    "    Other,",
  ].join("\n");
  expect(Object.fromEntries(variants(source, "Command"))).toEqual({
    Sort: "Declares a `Sort`.\n```egglog\n(sort A)\n```\n\nMore.",
    Rule: "A rule.",
  });
  expect(itemComment("/// Runs once.\npub struct For;", "pub struct For")).toBe("Runs once.");
});

test("reads the types of a primitive in each form of its definition", () => {
  const source = `
    add_literal_prim!(eg, "/" = |a: F, b: F| -?> F { a / b });
    add_literal_prim!(eg, "+" = |a: i64, b: i64| -?> i64 { a.checked_add(b) });
    add_primitive_with_validator!(eg, "+" = [xs: S] -> S {{ y }}, validator);
    add_primitive!(eg, "set-of" = {self.clone(): SetSort} [xs: # (self.element())] -> @SetContainer (arc) { x });
    add_primitive_with_validator!(
        &mut eg,
        "!=" = |a: #, b: #| -?> () { (a != b).then_some(()) },`;
  expect(Object.fromEntries(primitives([source]))).toEqual({
    "/": ["(/ f64 f64) -?> f64"],
    "+": ["(+ i64 i64) -?> i64", "(+ String…) -> String"],
    "set-of": ["(set-of element…) -> Set"],
    "!=": ["(!= any any) -?> Unit"],
  });
});

test("reads a list of forms and the parser's options", () => {
  const list = "- **`(seq step...)`** — run each,\n  in order.\n- `(for x)` once.\n\n# More";
  expect([...entries(list)]).toEqual([
    ["seq", "**`(seq step...)`** — run each, in order."],
    ["for", "`(for x)` once."],
  ]);
  expect(options('(":when", w) (":internal-let", l) (":cost", c) (":when", w)')).toEqual([
    ":cost",
    ":when",
  ]);
});
