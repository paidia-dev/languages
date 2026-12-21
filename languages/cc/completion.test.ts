import { describe, expect, it } from "vitest";
import { argumentStart, candidates, declaration, items, signatures, wordAt } from "./completion.ts";

const MEMBERS = `COMPLETION: at : [#reference#]at(<#size_type n#>)
COMPLETION: push_back : [#void#]push_back(<#const_reference x#>) : Adds an element.
COMPLETION: push_back : [#void#]push_back(<#value_type &&x#>)
COMPLETION: size : [#size_type#]size()[# const#]
COMPLETION: operator= : [#vector<int> &#]operator=(<#vector<int> &&x#>)
COMPLETION: secret (Inaccessible) : [#int#]secret
COMPLETION: vector : vector::
`;
const NAMES = `COMPLETION: Pattern : [#size_t#]sizeof(<#expression-or-type#>)
COMPLETION: Pattern : if (<#condition#>) {
COMPLETION: EOF : EOF
COMPLETION: int
COMPLETION: argc : [#int#]argc
COMPLETION: puts : [#int#]puts(<#const char *__restrict _Nonnull#>)
COMPLETION: __hidden : [#int#]__hidden
COMPLETION: std : std::
COMPLETION: <deduction guide for pair> : [#std::pair<T1, T2>#]pair(<#T1#>, <#T2#>)
COMPLETION: allocator<_Tp> : allocator<<#class Tp#>>()
COMPLETION: swap : [#void#]swap(<#std::__2::any &x#>, <#std::__2::any &y#>)
`;

describe("completion", () => {
  it("offers a member once, with its overloads counted, without operators", () => {
    expect(items(candidates(MEMBERS, true), "", true)).toEqual([
      { label: "at", kind: 2, detail: "reference at(size_type n)" },
      {
        label: "push_back",
        kind: 2,
        detail: "void push_back(const_reference x) (+1 more)",
        documentation: "Adds an element.",
      },
      { label: "size", kind: 2, detail: "size_type size() const" },
    ]);
  });

  it("offers names, keywords and macros, and the library's own names only after a _", () => {
    const offered = items(candidates(NAMES, false), "", false);
    expect(offered.map((i) => [i.label, i.kind, i.detail])).toEqual([
      ["sizeof", 14, undefined],
      ["if", 14, undefined],
      ["EOF", 21, undefined],
      ["int", 14, undefined],
      ["argc", 6, "int argc"],
      ["puts", 3, "int puts(const char *)"],
      ["std", 9, "std::"],
      ["swap", 3, "void swap(std::any &x, std::any &y)"],
    ]);
    expect(items(candidates(NAMES, false), "__h", false).map((i) => i.label)).toContain("__hidden");
  });

  it("describes a name for a hover by its declarations", () => {
    expect(declaration(candidates(MEMBERS, true), "push_back", "cpp")).toBe(
      "```cpp\nvoid push_back(const_reference x)\nvoid push_back(value_type &&x)\n```\nAdds an element.",
    );
    expect(declaration(candidates(NAMES, false), "int", "c")).toBeNull();
  });

  it("finds the word at a place, and whether it is a member", () => {
    expect(wordAt("  v.push_back(x);", 6)).toEqual({ start: 4, word: "push_back", member: true });
    expect(wordAt("p->next = 1", 3)).toEqual({ start: 3, word: "next", member: true });
    expect(wordAt("a + 12", 5).word).toBe("");
  });
});

describe("signatures", () => {
  it("reads the parameters and the one the cursor is at", () => {
    expect(
      signatures(`OVERLOAD: [#void#]fill(<#std::pair<int, char> p#>, int count{#, int step#})
OVERLOAD: [#void#]fill()
`),
    ).toEqual({
      signatures: [
        {
          label: "void fill(std::pair<int, char> p, int count, int step)",
          parameters: [
            { label: "std::pair<int, char> p" },
            { label: "int count" },
            { label: "int step" },
          ],
          activeParameter: 0,
        },
        { label: "void fill()", parameters: [] },
      ],
      activeSignature: 0,
      activeParameter: 0,
    });
    expect(signatures("")).toBeNull();
  });

  it("asks after the call's open parenthesis or its last comma", () => {
    const start = (text: string) => {
      const lines = text.split("\n");
      const line = lines.length - 1;
      return argumentStart(lines, { line, character: (lines[line] as string).length });
    };
    expect(start("  add(1, twice(")).toEqual({ line: 0, character: 15 });
    expect(start("  add(1, f(2, 3), 4")).toEqual({ line: 0, character: 17 });
    expect(start('printf("(,",\n  a')).toEqual({ line: 0, character: 12 });
    expect(start("int f() {\n  x = 1")).toBeUndefined();
    expect(start("add(1);\n  x")).toBeUndefined();
  });
});
