import { expect, test } from "vitest";
import { type ClassNames, completion, type Visible } from "./class-names.ts";

const names: ClassNames = {
  packages: {
    "java.lang": { Math: [7, [["max", 2, "int max(int, int)"]]], Module: [7, []] },
    "java.util": { Map: [8, [["of", 2, ""]]], "Map.Entry": [8, [["copyOf", 2, ""]]] },
    "scala.collection.immutable": { List: [9, [["fill", 2, ""]]] },
    "scala.collection.mutable": { ListBuffer: [7, []] },
    "scala.collection": { mutable: [9, []] },
    scala: { math: [9, [["Pi", 2, "Pi: Double"]]] },
  },
  aliases: { List: "scala.collection.immutable.List" },
};
const visible: Visible = {
  noCode: /\/\/.*|"(?:\\.|[^"\\\n])*"/g,
  packages: () => ["java.lang", "scala"],
  nested: true,
  importing: (name) => `import ${name};`,
};
/** What is offered at the `^`. */
const at = (marked: string) =>
  completion(names, visible, { text: marked.replace("^", "") }, marked.indexOf("^"));
const labels = (marked: string) => at(marked).map((i) => i.label);

test("what follows the name of a class", () => {
  expect(at("int n = Math.m^;")).toEqual([{ label: "max", kind: 2, detail: "int max(int, int)" }]);
  expect(labels("Map.^")).toEqual(["of", "Entry"]);
  expect(labels("Map.Entry.^")).toEqual(["copyOf"]);
  expect(labels("java.util.^")).toEqual(["Map"]);
  expect(labels("import java.util.Map as M\nM.^")).toEqual(["of", "Entry"]);
  expect(labels("import java.util.{Map => M}\nM.^")).toEqual(["of", "Entry"]);
  // Under the name that Scala has for it, and a package's own object.
  expect(labels("List.^")).toEqual(["fill"]);
  expect(labels("math.^")).toEqual(["Pi"]);
});

test("a package that is imported or in sight is followed as its whole path is", () => {
  expect(labels("scala.collection.mutable.^")).toEqual(["ListBuffer"]);
  expect(labels("import scala.collection.mutable\nmutable.^")).toEqual(["ListBuffer"]);
  expect(labels("collection.mutable.List^")).toEqual(["ListBuffer"]);
  expect(labels("collection.^")).toEqual(["immutable", "mutable"]);
  expect(labels("def f(collection: A) = collection.^")).toEqual([]);
  const flat = { ...visible, nested: false };
  expect(completion(names, flat, { text: "collection." }, 11)).toEqual([]);
});

/** The text once `Map` is chosen at the `^`. */
const chosen = (marked: string) => {
  const text = marked.replace("^", "");
  const [edit] = at(marked).find((i) => i.label === "Map")?.additionalTextEdits ?? [];
  const lines = text.split("\n");
  const { line = 0, character = 0 } = edit?.range.start ?? {};
  const offset = lines.slice(0, line).join("\n").length + (line > 0 ? 1 : 0) + character;
  return text.slice(0, offset) + edit?.newText + text.slice(offset);
};

test("an import stands after the last one at the head, and before the first declaration", () => {
  const added = "import java.util.Map;";
  for (const [before, after] of [
    ["import a.{\n  B,\n  C\n}\n", "\nval x = M^"],
    ["import a.\n  B;\n", "class A { M^ }"],
    ["import a.B // Why {\n", "val x = M^"],
    ["", "object A { M^ }\nimport a.B\nobject C"],
    ["import a.B\n", "import c.{\nobject A { M^ }"],
    ["", "package a {\n  object A { M^ }\n}"],
  ] as const)
    expect(chosen(before + after)).toBe(`${before}${added}\n${after.replace("^", "")}`);
  expect(chosen("package a; class A { M^ }")).toBe(`package a;\n${added}\n class A { M }`);
  expect(chosen("import a.B; /* a\n b */ class A { M^ }")).toBe(
    `import a.B;\n${added}\n /* a\n b */ class A { M }`,
  );
});

test("the name of a class brings its import", () => {
  const text = "package a;\nimport java.io.File;\nclass A { M^ }";
  expect(at(text).map((i) => [i.label, i.additionalTextEdits?.[0]])).toEqual([
    ["Math", undefined],
    ["Module", undefined],
    [
      "Map",
      {
        range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } },
        newText: "import java.util.Map;\n",
      },
    ],
  ]);
  expect(at("import java.util.*;\nM^").every((i) => !i.additionalTextEdits)).toBe(true);
  // Among the reader's lines, not among the page's before them.
  const hidden = completion(names, visible, { text: "import a.B;\nMa", codeStart: 12 }, 14);
  expect(hidden.at(-1)?.additionalTextEdits?.[0]?.range.start.line).toBe(1);
});

test("an import goes on by packages", () => {
  expect(labels("import ^")).toEqual(["java", "scala"]);
  expect(labels("import java.^")).toEqual(["lang", "util"]);
  expect(labels("import java.util.M^")).toEqual(["Map"]);
});

test("nothing after a value, in a text, or for a class of the program's own", () => {
  for (const text of ['"a".^', "f(1).M^", "x.^", '"M^"', "// M^", "m^", "class Math {} Math.^"])
    expect(labels(text), text).toEqual([]);
});
