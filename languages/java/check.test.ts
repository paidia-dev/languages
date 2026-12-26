import { expect, test } from "vitest";
import { composed, TESTS, withoutRefused } from "./check.ts";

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

test("only an annotation in the code switches off or names a test that javac refuses", () => {
  /** What is said of `void adds()`, which calls what is not there. */
  const refused = (tests: string) => {
    const made = composed("int other() { return 1; }", tests);
    const file = made.files[made.file];
    const startPosition = (file?.text ?? "").indexOf("total(");
    const message = "cannot find symbol: total";
    const error = { severity: "error", fileName: file?.path, startPosition, message };
    const found = withoutRefused([error] as never, made.files, made)?.refused ?? [];
    return found.map(({ name, disabled }) => [name, disabled]);
  };
  const adds = "void adds() { total(1); }";
  for (const [tests, name, disabled] of [
    [`@Test // @Disabled("no") @DisplayName("no")\n${adds}`, "adds"],
    [`class Total /* was @Disabled */ { @Test ${adds} }`, "adds"],
    [`@Test @DisplayName("not @Disabled") ${adds}`, "not @Disabled"],
    [`/* @Disabled("no") */ @Test @Disabled("later") ${adds}`, "adds", "later"],
    [`@Nested @org.junit.jupiter.api.Disabled class Total { @Test ${adds} }`, "adds", ""],
  ])
    expect([tests, refused(tests as string)]).toEqual([tests, [[name, disabled]]]);
});
