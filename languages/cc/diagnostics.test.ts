import { describe, expect, it } from "vitest";
import { OUTSIDE, parse, pieces, stopped } from "./diagnostics.ts";
import { Source } from "./source.ts";

const at = (line: number, character: number, end: number) => ({
  start: { line, character },
  end: { line, character: end },
});

const TYPO = new Source("c", '#include <stdio.h>\nint x = pritnf("%d", 1l);\n');
const TYPO_SAID = `\x1b[1mmain.c:2:9:{2:9-2:15}: \x1b[0m\x1b[0;1;31merror: \x1b[0m\x1b[1muse of undeclared identifier 'pritnf'; did you mean 'printf'?\x1b[0m
    2 |  int x = pritnf("%d", 1l);
      |          ^~~~~~
      |          printf
fix-it:"main.c":{2:9-2:15}:"printf"
\x1b[1m/sysroot/include/stdio.h:126:5: \x1b[0m\x1b[0;1;36mnote: \x1b[0m'printf' declared here
  126 |  int printf(const char *__restrict, ...);
      |      ^
\x1b[1mmain.c:2:22:{2:22-2:24}{2:17-2:19}: \x1b[0m\x1b[0;1;35mwarning: \x1b[0m\x1b[1mformat specifies type 'int' but the argument has type 'long' [-Wformat]\x1b[0m
fix-it:"main.c":{2:17-2:19}:"%ld"
1 warning and 1 error generated.
`;

describe("parse", () => {
  const uri = "playground:///a.c";
  const outside = { uri: OUTSIDE, range: at(0, 0, 0) };
  it("gives each diagnostic its range, its notes and clang's fix", () => {
    expect(parse(TYPO_SAID, TYPO, uri)).toEqual([
      {
        range: at(1, 8, 14),
        severity: 1,
        source: "clang",
        message: "use of undeclared identifier 'pritnf'; did you mean 'printf'?",
        relatedInformation: [{ location: outside, message: "'printf' declared here" }],
        fixes: [
          {
            title: "change 'pritnf' to 'printf'",
            edits: [{ range: at(1, 8, 14), newText: "printf" }],
          },
        ],
      },
      {
        range: at(1, 21, 23),
        severity: 2,
        source: "clang",
        code: "-Wformat",
        message: "format specifies type 'int' but the argument has type 'long'",
        fixes: [
          { title: "change '%d' to '%ld'", edits: [{ range: at(1, 16, 18), newText: "%ld" }] },
        ],
      },
    ]);
  });

  it("puts an error inside the library at the reader's line that led there, once", () => {
    const error = (line: number) => `/sysroot/v1/sort.h:${line}:7: error: no match for operator
/sysroot/v1/sort.h:9:7: note: in instantiation of function template 'std::__sort' requested here
main.cpp:3:3: note: in instantiation of function template 'std::sort' requested here
`;
    const source = new Source("cpp", "#include <algorithm>\nint main() {\n  sort(l);\n}\n");
    const said = `In file included from main.cpp:1:\n${error(4)}${error(8)}`;
    expect(parse(said, source, uri)).toEqual([
      {
        range: at(2, 2, 6),
        severity: 1,
        source: "clang",
        message: "no match for operator",
        relatedInformation: [
          {
            location: { uri, range: at(2, 2, 6) },
            message: "in instantiation of function template 'std::sort' requested here",
          },
        ],
        fixes: [],
      },
    ]);
  });

  it("puts an error of a header without such a note at its #include", () => {
    const source = new Source("c", "\n#include <threads.h>\n");
    const said = `In file included from main.c:2:\n/sysroot/threads.h:5:2: error: "no threads"\n`;
    expect(parse(said, source, uri)).toMatchObject([
      { range: at(1, 0, 20), message: '"no threads"' },
    ]);
  });
});

describe("pieces", () => {
  it("is clang's own text, a piece for each diagnostic with its place", () => {
    const found = pieces(TYPO_SAID, TYPO);
    expect(found.map((p) => p.range)).toEqual([at(1, 8, 14), at(1, 21, 23), undefined]);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: an escape sequence starts with one.
    expect(found.map((p) => p.text.replace(/\x1b\[[\d;]*m/g, ""))).toEqual([
      `main.c:2:9: error: use of undeclared identifier 'pritnf'; did you mean 'printf'?
    2 | int x = pritnf("%d", 1l);
      |         ^~~~~~
      |         printf
/sysroot/include/stdio.h:126:5: note: 'printf' declared here
  126 | int printf(const char *__restrict, ...);
      |     ^
`,
      "main.c:2:22: warning: format specifies type 'int' but the argument has type 'long' [-Wformat]\n",
      "1 warning and 1 error generated.\n",
    ]);
    expect(pieces("", TYPO)).toEqual([]);
  });

  it("puts the colours of the code back in their place", () => {
    const shown = (line: string) => pieces(`${line}\n`, TYPO)[0]?.text;
    expect(shown("    1 | \x1b[0;34m in\x1b[0mt a =\x1b[0;32m \x1b[0m1;\x1b[0m")).toBe(
      "    1 | \x1b[0;34mint\x1b[0m a = \x1b[0;32m1\x1b[0m;\x1b[0m\n",
    );
    expect(shown("      | \x1b[0;1;32m     ^")).toBe("      | \x1b[0;1;32m    ^\n");
  });
});

describe("stopped", () => {
  it("stands at the first line that is new, else at the last one with code", () => {
    const text = "int a;\nint deep;\nint b;\n\n";
    expect(stopped("too deep", text, "int a;\nint b;\n").range).toEqual(at(1, 0, 9));
    expect(stopped("too deep", text).range).toEqual(at(2, 0, 6));
    expect(stopped("too deep", "").range).toEqual(at(0, 0, 0));
  });
});
