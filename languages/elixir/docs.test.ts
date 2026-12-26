import { describe, expect, it } from "vitest";
import { completion, definition, type Docs, hover, locals } from "./docs.ts";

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
    const about = (arity: number, from: number) => ({
      ...{ arity, least: arity, from },
      ...{ spec: "", doc: "" },
    });
    expect(locals(TEXT)).toEqual([
      { module: "Shape.Point", name: "origin", head: "def origin", line: 2, ...about(0, 2) },
      { module: "Shape", name: "area", head: "def area(%{size: s})", line: 5, ...about(1, 5) },
      { module: "Shape", name: "half?", head: "defp half?(n)", line: 7, ...about(1, 7) },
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

  it("finds the definition of one of the text, and the comment above it", () => {
    const text = `${TEXT.replace("  def area(%{", "  # Its area.\n  def area(%{")}`;
    const document = { uri: "playground:///a", text };
    const place = { line: 11, character: 30 };
    expect(hover(docs, text, place)).toContain("\n\nIts area.\n\nDefined on line 7.");
    expect(definition(document, place)).toEqual({
      uri: document.uri,
      range: { start: { line: 6, character: 6 }, end: { line: 6, character: 10 } },
    });
    expect(definition(document, { line: 11, character: 14 })).toBeNull();
  });

  it("shows the @doc and the @spec above a function, and the comment above these", () => {
    const text = `defmodule A do
  # Of a circle.
  @doc """
  Its *area*.

      iex> area(1)
  """
  @spec area(number) ::
          number
  def area(r), do: r * r

  @doc "Says \\"hi\\"."
  def hi, do: area(2)
end
A.hi()
`;
    expect(hover(docs, text, { line: 12, character: 15 })).toBe(
      [
        "```elixir\ndef area(r)\n@spec area(number) ::\n        number\n```",
        "Of a circle.",
        "Its *area*.\n\n    iex> area(1)",
        "Defined on line 10.",
      ].join("\n\n"),
    );
    expect(hover(docs, text, { line: 14, character: 3 })).toContain('\n\nSays "hi".\n\n');
  });

  it("goes by the number of arguments and the module, and not from a variable or a text", () => {
    const text = `defmodule A do
  def f(x), do: x
  def f(x, y), do: x + y
  def g(x, y \\\\ 1, z), do: x + y + z
  defp help, do: 1
  def area(r), do: help() + f(r)
end

defmodule B do
  def help(), do: 2
  def h(area) do
    help() + A.USE
  end
end
`;
    /** The line, from 1, that a use in \`B\` leads to from its first letter. */
    const line = (use: string) => {
      const document = { uri: "a", text: text.replace("A.USE", use) };
      const character = 13 + (/^A\.|^1 \|> A\.|^&A\./.exec(use)?.[0].length ?? 0);
      return (definition(document, { line: 11, character })?.range.start.line ?? -1) + 1;
    };
    expect(line("A.f(1)")).toBe(2);
    expect(line("A.f(1, 2)")).toBe(3);
    expect(line("A.f(fn a, b -> a end, {2, 3})")).toBe(3);
    expect(line("1 |> A.f(2)")).toBe(3);
    expect(line("&A.f/2")).toBe(3);
    expect(line("A.g(1, 2)")).toBe(4);
    expect(line("A.f(1, 2, 3)")).toBe(0);
    expect(line("A.help()")).toBe(0);
    expect(line("area")).toBe(0);
    expect(line('" area(1)"')).toBe(0);
    const at = (character: number, line: number) =>
      definition({ uri: "a", text }, { line, character })?.range.start.line;
    expect(at(5, 11)).toBe(9);
    expect(at(21, 5)).toBe(4);
    expect(at(7, 2)).toBe(2);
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
