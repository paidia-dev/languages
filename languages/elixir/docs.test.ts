import { describe, expect, it } from "vitest";
import { completion, type Docs, hover, locals } from "./docs.ts";

const docs: Docs = {
  modules: {
    Enum: {
      doc: "Functions for collections.",
      functions: {
        "map/2": ["map(enumerable, fun)", "@spec map(t(), fun()) :: list()", "Maps.\n\nMore."],
        "reduce/2": ["reduce(enumerable, fun)", "", ""],
        "reduce/3": ["reduce(enumerable, acc, fun)", "", ""],
      },
    },
    "Enum.EmptyError": { doc: "Raised.", functions: {} },
    Kernel: {
      doc: "The default environment.",
      functions: {
        "+/2": ["left + right", "", ""],
        "length/1": ["length(list)", "", "The length."],
      },
    },
  },
};
const TEXT = `defmodule Shape do
  defmodule Point do
    def origin, do: {0, 0}
  end

  def area(%{size: s}), do: s * s
  def area(_), do: 0
  defp half?(n) when n > 1, do: n / 2
end

total = Enum.map([1], &Shape.area/1)
length(total)
`;
const labels = (text: string, line: number, character: number) =>
  completion(docs, text, { line, character }).map((c) => c.label);

describe("Elixir's names in a text", () => {
  it("finds each function once, with its module", () => {
    expect(locals(TEXT)).toEqual([
      { module: "Shape.Point", name: "origin", head: "def origin", line: 2 },
      { module: "Shape", name: "area", head: "def area(%{size: s})", line: 5 },
      { module: "Shape", name: "half?", head: "defp half?(n)", line: 7 },
    ]);
  });

  it("explains a library's function, one of the text, a module and one of Kernel's", () => {
    const at = (line: number, character: number) => hover(docs, TEXT, { line, character });
    expect(at(10, 14)).toContain("Enum.map(enumerable, fun)\n@spec map(");
    expect(at(10, 9)).toContain("Functions for collections.");
    expect(at(10, 30)).toContain("def area(%{size: s})");
    expect(at(11, 2)).toContain("The length.");
    expect(at(10, 2)).toBeNull();
    // A key of a map is no function.
    expect(at(5, 14)).toBeNull();
  });

  it("completes after a module, and at the start of a word", () => {
    const with_ = (line: string) => `${TEXT}${line}`;
    expect(labels(with_("Enum.re"), 12, 7)).toEqual(["map", "reduce", "EmptyError"]);
    expect(labels(with_("Shape."), 12, 6)).toEqual(["area", "half?", "Point"]);
    expect(labels(with_("En"), 12, 2)).toEqual(["Enum", "Kernel", "Shape"]);
    const names = labels(with_("t"), 12, 1);
    expect(names).toEqual(expect.arrayContaining(["total", "area", "length", "do"]));
    expect(names).not.toContain("+");
    expect(labels(with_("# En"), 12, 4)).toEqual([]);
    expect(labels(with_("x = :le"), 12, 7)).toEqual([]);
  });
});
