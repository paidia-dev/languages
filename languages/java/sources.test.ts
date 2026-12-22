import { describe, expect, it } from "vitest";
import {
  documentDiagnostics,
  explained,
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

describe("sources", () => {
  it("puts hidden code in files beside the document", () => {
    expect(sources("a", [{ text: "b" }])).toEqual([
      { path: "Main.java", text: "a" },
      { path: "Setup1.java", text: "b" },
    ]);
  });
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
    const two = sources("public class A {}", [{ text: "public class A {}" }]);
    expect(
      renamed(two, [misnamed("A"), { ...misnamed("A"), fileName: "Setup1.java" }]),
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

describe("documentDiagnostics", () => {
  const files = sources("int x = 1\nint y;\n", [{ text: "int z" }]);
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
    expect(said("interface List", "")).toContain("its List is");
    expect(said("class Long", "record  Long(int x) {}")).toBe("");
    expect(said("class Main", "void main() {}")).toBe("");
    expect(said("variable z of type int[]", "")).toBe("");
    expect(said("variable t of type T\n  where T is a type-variable:", "")).toBe("");
  });
  it("names the file of an error in hidden code, at the document's start", () => {
    const [d] = documentDiagnostics(
      [diagnostic({ fileName: "Setup1.java", severity: "warning", startPosition: 5 })],
      files,
    );
    expect(d).toMatchObject({
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      severity: 2,
      message: "Setup1.java: ';' expected",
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
