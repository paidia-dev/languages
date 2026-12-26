import { describe, expect, test } from "vitest";
import {
  complete,
  declarations,
  definitionsOf,
  Kind,
  ownDeclarations,
  wordAt,
} from "./declarations.ts";
import { compileErrors } from "./engine.ts";

const MODULE = `/// Adds two numbers.
def plus(a: Int, b: Int): Int = a + b

interface Console {
  def log(text: String): Unit
}

type Shape {
  Circle(radius: Int);
  Square(side: Int)
}

extern def println(value: String): Unit
`;

describe("declarations", () => {
  const found = declarations(MODULE, "demo");

  test("reads top-level declarations with their signature and comment", () => {
    const plus = found.find((d) => d.name === "plus");
    expect(plus).toMatchObject({
      kind: Kind.Function,
      signature: "def plus(a: Int, b: Int): Int",
      doc: "Adds two numbers.",
      module: "demo",
    });
  });

  test("reads interface operations and constructors", () => {
    expect(found.find((d) => d.name === "log")?.kind).toBe(Kind.Method);
    expect(found.find((d) => d.name === "Circle")?.kind).toBe(Kind.Constructor);
    expect(found.find((d) => d.name === "Square")?.kind).toBe(Kind.Constructor);
  });

  test("reads an extern declaration", () => {
    expect(found.find((d) => d.name === "println")?.signature).toBe(
      "extern def println(value: String): Unit",
    );
  });

  test("a document's own declarations include private ones, at any depth", () => {
    const own = ownDeclarations("private def helper() = 1\ndef main() = {\n  val x = 1\n}\n");
    expect(own.map((d) => [d.name, d.line])).toEqual([
      ["helper", 0],
      ["main", 1],
      ["x", 2],
    ]);
  });
});

test("a definition is a constructor's or an operation's too, and none of several values", () => {
  const text = `type T { A(); B(x: Int) }
type U[A] {
  Circle(radius: Int);
  Dot()
}
interface Log { def log(text: String): Unit }
def f() = { val x = 1; x }
def g() = {
  val y = A()
  val z = 1
}
def h(o: Int) = {
  val y = B(1)
}
def h(o: Bool) = 1
`;
  const of = (name: string) => definitionsOf(text, name).map(({ line }) => line);
  expect([of("A"), of("B"), of("Circle"), of("Dot"), of("log")]).toEqual([[0], [0], [2], [3], [5]]);
  expect([of("z"), of("y"), of("h"), of("Int")]).toEqual([[9], [], [11, 14], []]);
  expect(definitionsOf(text, "B")[0]?.signature).toBe("B(x: Int)");
});

describe("completion", () => {
  const visible = declarations(MODULE, "demo");
  const paths = ["list", "option", "my/lib"];

  test("offers names and keywords by prefix, replacing the prefix", () => {
    const items = complete("def main() = pl", { line: 0, character: 15 }, visible, paths);
    expect(items.map((i) => i.label)).toEqual(["plus"]);
    expect(items[0]?.textEdit.range.start.character).toBe(13);
    const keywords = complete("va", { line: 0, character: 2 }, visible, paths);
    expect(keywords.map((i) => i.label)).toContain("val");
    expect(keywords.map((i) => i.label)).toContain("var");
  });

  test("after a dot offers functions only", () => {
    const items = complete("x.", { line: 0, character: 2 }, visible, paths);
    expect(items.every((i) => i.kind === Kind.Function)).toBe(true);
    expect(items.map((i) => i.label)).toContain("plus");
  });

  test("after import offers module paths", () => {
    const items = complete("import my/", { line: 0, character: 10 }, visible, paths);
    expect(items.map((i) => i.label)).toEqual(["my/lib"]);
  });
});

test("wordAt finds the identifier at a position", () => {
  expect(wordAt("def main() = 1", { line: 0, character: 5 })?.word).toBe("main");
  expect(wordAt("def main() = 1", { line: 0, character: 11 })).toBeNull();
});

describe("compileErrors", () => {
  test("reads the messages about the main file and drops the others", () => {
    const text =
      "[error] other.effekt:2:3: stale\n[error] main.effekt:1:1: No main function defined [deadcode-elimination]\nmore";
    expect(compileErrors(text)).toEqual([
      {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        severity: 1,
        source: "effekt [deadcode-elimination]",
        message: "No main function defined\nmore",
      },
    ]);
  });

  test("leaves the source plain for a message without a phase", () => {
    expect(compileErrors("[error] main.effekt:2:1: Something [odd] here")[0]).toMatchObject({
      source: "effekt",
      message: "Something [odd] here",
    });
  });

  test("keeps a text it cannot read as one message", () => {
    expect(compileErrors("odd")[0]?.message).toBe("odd");
  });
});
