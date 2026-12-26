import { expect, test } from "vitest";
import { arity, completion, definition, type Docs, hover, locals } from "./docs.ts";

const docs: Docs = {
  modules: {
    lists: {
      doc: "List processing functions.",
      functions: {
        "seq/2": ["seq(From, To)", "-spec seq(From, To) -> Seq.", "A list.\n\nMore."],
        "seq/3": ["seq(From, To, Incr)", "-spec seq(From, To, Incr) -> Seq.", "In steps."],
      },
    },
    erlang: {
      doc: "The Erlang BIFs.",
      functions: {
        "length/1": ["length(List)", "-spec length(List) -> integer().", "Its length."],
        "halt/0": ["halt()", "", "Ends."],
        "exit/1": ["exit(R)", "", "Equivalent to `exit(self(), R)`.\n\nRaises it.\n\nMore."],
        "node/0": ["node()", "", "Equivalent to `node(self())`."],
      },
    },
  },
  imported: ["length/1"],
};
const text = [
  "-module(a).",
  "-record(point, {x, y}).",
  "-spec area({number(), number()}) -> number().",
  "area({A, B}) -> A * B.",
  "main() ->",
  "    Numbers = lists:seq(1, length([a, $,])),",
  '    [area({N, 2}) || N <- Numbers] ++ "a, b".',
  "",
].join("\n");
const hoverAt = (line: number, word: string) =>
  hover(docs, text, { line, character: (text.split("\n")[line] as string).indexOf(word) + 1 });

test("a call's arguments are counted past nesting, strings and characters", () => {
  expect(arity("f()", 1)).toBe(0);
  expect(arity('f({a, b}, "x, y", $,)', 1)).toBe(3);
  expect(arity("f(a, % one, two\n b)", 1)).toBe(2);
  expect(arity("f(a", 1)).toBeUndefined();
});

test("the text's functions, with their specs", () => {
  expect(locals(text)).toEqual([
    {
      name: "area",
      arity: 1,
      head: "-spec area({number(), number()}) -> number().",
      line: 3,
      from: 2,
    },
    { name: "main", arity: 0, head: "main()", line: 4, from: 4 },
  ]);
});

test("hover on a library function, a module, a function of the text and a BIF", () => {
  expect(hoverAt(5, "seq")).toBe("```erlang\n-spec seq(From, To) -> Seq.\n```\nA list.\n\nMore.");
  expect(hoverAt(5, "lists")).toBe("```erlang\nlists\n```\nList processing functions.");
  expect(hoverAt(6, "area")).toContain("-spec area(");
  expect(hoverAt(6, "area")).toContain("Defined on line 4.");
  expect(hoverAt(5, "length")).toContain("Its length.");
  expect(hoverAt(5, "Numbers")).toBeNull();
});

test("a function of the text is found by its call, with the comment above its spec", () => {
  const document = {
    uri: "playground:///a",
    text: "%% Not hers.\n\n%% Its area.\n-spec area(term()) -> number().\narea(_) -> 1.\nmain() -> area(x), area.\n",
  };
  const at = (character: number) => ({ line: 5, character });
  expect(hover(docs, document.text, at(12))).toBe(
    "```erlang\n-spec area(term()) -> number().\n```\n\nIts area.\n\nDefined on line 5.",
  );
  expect(definition(document, at(12))).toEqual({
    uri: document.uri,
    range: { start: { line: 4, character: 0 }, end: { line: 4, character: 4 } },
  });
  // An atom, and a function of the library.
  expect(definition(document, at(21))).toBeNull();
  expect(
    definition({ ...document, text: "main() -> lists:area(1)." }, { line: 0, character: 18 }),
  ).toBeNull();
});

test("completion after a module, a `#`, a `-`, a capital and a letter", () => {
  const labels = (line: string) =>
    completion(docs, `${text}${line}`, { line: 7, character: line.length }).map((i) => i.label);
  expect(labels("    lists:s")).toEqual(["seq"]);
  expect(labels("    #po")).toEqual(["point"]);
  expect(labels("-mod")).toContain("module");
  expect(labels("    N")).toEqual(["A", "B", "Numbers"]);
  const all = labels("    l");
  expect(all).toEqual(expect.arrayContaining(["area", "main", "length", "lists", "receive"]));
  expect(all).not.toContain("halt");
  expect(labels("    % l")).toEqual([]);
});

test("completion shows what a function does, and which call it stands for where that is all", () => {
  const shown = completion(docs, "erlang:", { line: 0, character: 7 });
  expect(shown.map((i) => [i.label, i.documentation])).toEqual(
    expect.arrayContaining([
      ["exit", { kind: "markdown", value: "Raises it." }],
      ["node", { kind: "markdown", value: "Equivalent to `node(self())`." }],
    ]),
  );
});
