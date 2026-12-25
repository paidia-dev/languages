import { expect, test } from "vitest";
import { composed, TESTS } from "./check.ts";

test("the tests join a compact file, and every place in them is still known", () => {
  const tests = 'import a.B;\nimport\n  a.C;\n@Test void one() { say("import x;"); }\n';
  const { files, file, firstLine, lineOf } = composed("int x;\nvoid main() {}", tests);
  const text = files[file]?.text ?? "";
  expect(text.split("\n")[0]).toBe("import a.B;import   a.C;int x;");
  expect(firstLine).toBe(2);
  expect(text.split("\n")[firstLine + 3]).toBe('@Test void one() { say("import x;"); }');
  expect(["a.B", "a.C", "@Test", "import x"].map((said) => lineOf(text.indexOf(said)))).toEqual([
    0, 1, 3, 3,
  ]);

  const apart = composed("class A {}", tests);
  expect(apart.files.slice(0, 2).map(({ path }) => path)).toEqual(["Main.java", TESTS]);
});
