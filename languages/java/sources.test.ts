import { describe, expect, it } from "vitest";
import {
  documentDiagnostics,
  explained,
  isCompact,
  type JavacDiagnostic,
  positions,
  renamed,
  shown,
  sources,
  stackLine,
} from "./sources.ts";

const diagnostic = (d: Partial<JavacDiagnostic>): JavacDiagnostic => ({
  severity: "error",
  fileName: "Main.java",
  message: "';' expected",
  startPosition: -1,
  endPosition: -1,
  ...d,
});

describe("renamed", () => {
  const files = sources("public class Primes {}");
  const misnamed = (name: string) =>
    diagnostic({
      message: `class ${name} is public, should be declared in a file named ${name}.java`,
    });
  it("names a file after its first public class", () => {
    expect(renamed(files, [misnamed("Primes"), misnamed("Other")])).toEqual([
      { path: "Primes.java", text: "public class Primes {}" },
    ]);
  });
  it("keeps the names of a program with another error, and two files apart", () => {
    expect(renamed(files, [diagnostic({})])).toBeUndefined();
    const two = [
      ...sources("public class A {}"),
      { path: "Tests.java", text: "public class A {}" },
    ];
    expect(
      renamed(two, [misnamed("A"), { ...misnamed("A"), fileName: "Tests.java" }]),
    ).toBeUndefined();
  });
});

describe("positions", () => {
  it("counts lines as Java ends them", () => {
    const at = positions("a\r\nb\rc\nd");
    expect([0, 3, 5, 7, 99].map(at)).toEqual([
      { line: 0, character: 0 },
      { line: 1, character: 0 },
      { line: 2, character: 0 },
      { line: 3, character: 0 },
      { line: 3, character: 1 },
    ]);
  });
});

it("a file is compact if a method or a field stands outside of any class", () => {
  for (const text of [
    "void main() {}",
    "import java.util.*;\n/** class A {} */\n@Deprecated static int x() { return 1; }",
    'String s = "class A {";\nclass A {}',
    "class A {}\nint[] xs = {1, 2};",
    '@SuppressWarnings({"a", "b"}) int x;',
  ])
    expect(isCompact(text), text).toBe(true);
  for (const text of [
    "",
    "// int x;\n",
    "package a.b;\nimport static a.B.*;\npublic final class A { int x; void main() {} };",
    '@SuppressWarnings({"a", "b"}) @Deprecated sealed interface A permits B {}\nrecord B(int x) {}',
    "enum E { A('{'), B; }",
  ])
    expect(isCompact(text), text).toBe(false);
});

describe("documentDiagnostics", () => {
  const files = [...sources("int x = 1\nint y;\n"), { path: "Tests.java", text: "int z" }];
  it("widens an empty place to the character that stands there", () => {
    const [d] = documentDiagnostics([diagnostic({ startPosition: 8, endPosition: 8 })], files);
    expect(d?.range).toEqual({
      start: { line: 0, character: 8 },
      end: { line: 0, character: 9 },
    });
  });
  it("widens an empty place at the end of a text to the character before it", () => {
    const [d] = documentDiagnostics([diagnostic({ startPosition: 9, endPosition: 9 })], files);
    expect(d).toEqual({
      range: { start: { line: 0, character: 8 }, end: { line: 0, character: 9 } },
      severity: 1,
      source: "javac",
      message: "';' expected",
    });
  });
  it("says of a class or a package of Java's library that it is not here", () => {
    const said = (message: string) =>
      documentDiagnostics([diagnostic({ message })], files)[0]?.message;
    expect(
      said(
        "cannot find symbol\n  symbol:   class Executors\n  location: package java.util.concurrent",
      ),
    ).toBe(
      "This playground does not have java.util.concurrent.Executors: its class library is a part of Java's.",
    );
    expect(said("package java.net.http does not exist")).toBe(
      "This playground does not have java.net.http: its class library is a part of Java's.",
    );
    expect(explained("Method java.io.Reader.transferTo(Ljava/io/Writer;)J was not found")).toBe(
      "This playground does not have java.io.Reader.transferTo: its class library is a part of Java's.",
    );
    const own = "cannot find symbol\n  symbol:   class Shape\n  location: class Main";
    expect(said(own)).toBe(own);
    expect(
      said("cannot find symbol\n  symbol:   variable ScopedValue\n  location: class Main"),
    ).toBe(
      "This playground does not have java.lang.ScopedValue: its class library is a part of Java's.",
    );
    // A name alone means Java's class where the program imports it, as a compact file does by itself.
    const missing = (name: string, text: string, kind = "class") =>
      explained(
        `cannot find symbol\n  symbol:   ${kind} ${name}\n  location: class Main`,
        sources(text),
      ).split("\n")[0];
    const executors =
      "This playground does not have java.util.concurrent.Executors: its class library is a part of Java's.";
    for (const text of [
      "void main() {}",
      "import java.util.concurrent.*;\nclass Main {}",
      "import java.util.concurrent.Executors;\nclass Main {}",
      "import module java.base;\nclass Main {}",
    ])
      expect(missing("Executors", text, "variable"), text).toBe(executors);
    for (const text of ["class Main {}", "import java.util.*;\nclass Main {}"])
      expect(missing("Executors", text), text).toBe("cannot find symbol");
    expect(missing("Lsit", "void main() {}")).toBe("cannot find symbol");
    expect(said("package shapes does not exist")).toBe("package shapes does not exist");
  });
  it("adds to a missing method of Java's that it may be missing here only", () => {
    const missing = (location: string) =>
      `cannot find symbol\n  symbol:   method foo(Map<String,Integer>)\n  location: ${location}`;
    const said = (location: string, text: string) =>
      explained(missing(location), sources(text)).slice(missing(location).length);
    expect(said("class Long", "class Main {}")).toBe(
      "\nOr this playground lacks it: its Long is a part of Java's.",
    );
    expect(said("variable q of type Map<String,List<Integer>>", "")).toContain("its Map is");
    expect(said("class java.lang.String", "")).toContain("its java.lang.String is");
    expect(said("interface Stream<T>", "")).toContain("its Stream is");
    expect(said("class Long", "record  Long(int x) {}")).toBe("");
    expect(said("class Main", "void main() {}")).toBe("");
    expect(said("variable z of type int[]", "")).toBe("");
    expect(said("variable t of type T", "")).toBe("");
  });
  it("names the file of an error beside the document, at the document's start", () => {
    const [d] = documentDiagnostics(
      [diagnostic({ fileName: "Tests.java", severity: "warning", startPosition: 5 })],
      files,
    );
    expect(d).toMatchObject({
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      severity: 2,
      message: "Tests.java: ';' expected",
    });
  });
});

describe("stackLine", () => {
  const stack = [
    "java.lang.IllegalStateException: boom",
    "\tat java.util.Objects.requireNonNull(Objects.java:20)",
    "\tat Main.main(Main.java:3)",
    "",
  ].join("\n");
  it("is the first frame in the document", () => {
    expect(stackLine(stack, "Main.java", 0)).toBe(2);
    expect(stackLine(stack, "Other.java", 0)).toBeUndefined();
  });
  it("counts from the reader's first line, after the page's own", () => {
    expect(stackLine(stack, "Main.java", 2)).toBe(4);
  });
});

describe("shown", () => {
  it("counts from the reader's first line, and marks the lines before it", () => {
    const at = (file: string, line: number) => shown({ file, line }, "Main.java", 2);
    expect(at("Main.java", 3)).toEqual({ file: "Main.java", line: 1 });
    expect(at("Main.java", 2)).toEqual({ file: "Hidden.java", line: 2 });
    expect(at("ArrayList.java", 2)).toEqual({ file: "ArrayList.java", line: 2 });
  });
});
