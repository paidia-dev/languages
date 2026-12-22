import { expect, test } from "vitest";
import { diagnostics, MAIN_URI, type Message, own, place, trace } from "./places.ts";

const call = (line: number, name = "f") => ({ name, uri: MAIN_URI, line, column: 3 });

test("lines count from the reader's first, a hidden one is the setup's", () => {
  expect(place(call(4), 3)).toBe("main.dart:1:3");
  expect(place(call(3), 3)).toBe("setup.dart:3:3");
  expect(place({ uri: MAIN_URI }, 3)).toBe("main.dart");
  expect(place({ uri: "file:///packages/a/src/b.dart", line: 2 }, 3)).toBe(
    "package:a/src/b.dart:2",
  );
});

test("the packages that hold a program's files are not the program's", () => {
  expect(own("file:///packages/path/path.dart")).toBe(true);
  expect(own("file:///packages/playground.path/path.dart")).toBe(false);
});

test("a trace is written as Dart does, a deep one shortened in the middle", () => {
  expect(trace([call(2), { name: "main", uri: MAIN_URI }], 0)).toBe(
    "#0      f (main.dart:2:3)\n#1      main (main.dart)\n",
  );
  const lines = trace(
    Array.from({ length: 200 }, () => call(1)),
    0,
  ).split("\n");
  expect(lines).toHaveLength(42);
  expect(lines[30]).toBe("...");
  expect(lines[40]).toMatch(/^#199 /);
});

const TEXT = "hidden\nint x = 'a';\n";
const message = (more: Partial<Message>): Message => ({
  severity: "error",
  message: "no",
  uri: MAIN_URI,
  ...more,
});

test("the compiler's messages are marks at their places", () => {
  const related = [message({ severity: "context", message: "Here.", offset: 11, length: 1 })];
  expect(
    diagnostics([message({ code: "C", offset: 15, length: 3, related })], TEXT, 1, []),
  ).toEqual([
    {
      range: { start: { line: 1, character: 8 }, end: { line: 1, character: 11 } },
      severity: 1,
      source: "dart",
      code: "C",
      message: "no\nmain.dart:1:5: Here.",
    },
  ]);
});

test("an import after a declaration is told of the hidden lines, if there are any", () => {
  const told = (hidden: number) => {
    const late = message({ code: "DirectiveAfterDeclaration", offset: 7 });
    return diagnostics([late], TEXT, hidden, [])[0]?.message;
  };
  expect(told(1)).toBe("no\nThe hidden lines before this text count too.");
  expect(told(0)).toBe("no");
});

test("one without a place is at the reader's first line, with the file it is about", () => {
  const [found] = diagnostics([message({ uri: "file:///packages/a/a.dart" })], TEXT, 1, []);
  expect(found?.range.start).toEqual({ line: 1, character: 0 });
  expect(found?.message).toBe("package:a/a.dart: no");
});

test("a package that is not there is told once, with those that are", () => {
  const missing = [
    message({ code: "PackageNotFound", message: "Couldn't resolve the package 'http'." }),
    message({ message: "Not found: 'package:http/http.dart'", offset: 0, length: 1 }),
  ];
  const told = (packages: string[]) =>
    diagnostics(missing, TEXT, 0, packages).map((found) => found.message.split("\n")[1]);
  expect(told([])).toEqual(["A playground has no packages from pub.dev."]);
  expect(told(["a", "b"])).toEqual(["The packages here are a, b."]);
});
