import { describe, expect, it } from "vitest";
import { beside, found } from "./engine.ts";
import { code, placed, queriesOf, reason } from "./program.ts";

describe("queriesOf", () => {
  it("reads the goals in comments, with their places", () => {
    const text = "p 1.\n% ?- p X.\n  %?- p 2 .\n%?-\n% a comment\np 3. % ?- p Y.\n";
    const queries = queriesOf(text);
    expect(queries.map((q) => q.goal)).toEqual(["p X.", "p 2 ."]);
    for (const q of queries) expect(text.slice(q.start, q.end)).toBe(q.goal);
  });

  it("goes on over comment lines up to a full stop", () => {
    const text = "% ?- p X,\n%    q X.\n% not of it\n";
    const [query] = queriesOf(text);
    expect(query?.goal).toBe("p X,\n   q X.");
    const q = query?.goal.indexOf("q") as number;
    expect(text[query?.places[q] as number]).toBe("q");
  });

  it("ends a goal without a full stop at the code or at the next query", () => {
    expect(queriesOf("% ?- p X\n% ?- p Y\np 1.\n").map((q) => q.goal)).toEqual(["p X", "p Y"]);
  });

  it("leaves out those before an offset", () => {
    const text = "% ?- hidden.\n% ?- own.\n";
    expect(queriesOf(text, 13).map((q) => q.goal)).toEqual(["own."]);
  });
});

describe("code", () => {
  it("blanks comments and strings, and keeps every place", () => {
    const text = 'p "a % \\" b" /* c\n*/ x. % d';
    expect(code(text)).toHaveLength(text.length);
    expect(code(text).replace(/\s+/g, " ").trim()).toBe("p x.");
  });
});

describe("placed", () => {
  const at = (file: string, line: number) =>
    `File "${file}", line ${line}, column 0, characters 1-2`;

  it("counts lines from the message's own", () => {
    expect(placed(`Declared in ${at("main.elpi", 3)}:`, "main.elpi", 5)).toBe(
      "Declared in 2 lines above:",
    );
    expect(placed(at("main.elpi", 6), "main.elpi", 5)).toBe("1 line below");
    expect(placed(at("main.elpi", 5), "main.elpi", 5)).toBe("this line");
  });

  it("names another file", () => {
    expect(placed(at("lib.elpi", 3), "main.elpi", 5)).toBe("lib.elpi, line 3");
  });
});

describe("reason", () => {
  const SYSTEM =
    "The program asks for something of the operating system that a browser does not give.";
  const STACK = "The program goes deeper than the browser's stack.";
  const MEMORY = "The program needs more memory than the browser gives.";

  it.each([
    ["caml_unix_pipe not implemented", SYSTEM],
    ["int_of_string", "A text is no whole number, or the number is too large."],
    ["Stack overflow", STACK],
    ["Maximum call stack size exceeded", STACK],
    ["too much recursion", STACK],
    ["Maximum call stack size exceeded.", STACK],
    ["Out of memory", MEMORY],
    ["Array buffer allocation failed", MEMORY],
    ["Division_by_zero", "Division_by_zero"],
  ])("says of %s", (message, said) => {
    expect(reason(new Error(message))).toBe(said);
  });

  it("tells an error of Elpi or of the program as it is", () => {
    for (const message of ["Stack overflow", "out of memory", "int_of_string"])
      expect(reason(Object.assign(new Error(message), { component: "builtins" }))).toBe(message);
  });
});

describe("found", () => {
  const files = new Map(["lib.elpi", "dir/a.elpi", "dir/b.elpi", "old.mod"].map((n) => [n, ""]));

  it("finds a file beside the one that accumulates it", () => {
    expect(found(files, null, "lib.elpi")).toBe("lib.elpi");
    expect(found(files, "dir", "a.elpi")).toBe("dir/a.elpi");
    expect(found(files, "dir", "../lib.elpi")).toBe("lib.elpi");
    expect(found(files, ".", "old.elpi")).toBe("old.mod");
    expect(found(files, "dir", "lib.elpi")).toBeUndefined();
  });

  it("reads a path from the root as one beside the code", () => {
    expect(beside("dir", "/lib.elpi")).toBe("lib.elpi");
  });
});
