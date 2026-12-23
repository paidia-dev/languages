import { expect, test } from "vitest";
import { composed, isCompact, TESTS } from "./check.ts";

test("a file is compact if a method or a field stands outside of any class", () => {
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

test("the tests join a compact file, and every place in them is still known", () => {
  const tests = 'import a.B;\nimport\n  a.C;\n@Test void one() { say("import x;"); }\n';
  const { files, file, firstLine, lineOf } = composed("int x;\nvoid main() {}", [], tests);
  const text = files[file]?.text ?? "";
  expect(text.split("\n")[0]).toBe("import a.B;import   a.C;int x;");
  expect(firstLine).toBe(2);
  expect(text.split("\n")[firstLine + 3]).toBe('@Test void one() { say("import x;"); }');
  expect(["a.B", "a.C", "@Test", "import x"].map((said) => lineOf(text.indexOf(said)))).toEqual([
    0, 1, 3, 3,
  ]);

  const apart = composed("class A {}", [{ text: "class Setup {}" }], tests);
  expect(apart.files.slice(0, 3).map(({ path }) => path)).toEqual([
    "Main.java",
    "Setup1.java",
    TESTS,
  ]);
});
