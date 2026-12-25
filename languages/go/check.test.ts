import { expect, test } from "vitest";
import { declaredTests } from "./check.ts";
import { functionsOf } from "./functions.ts";

const file = (...lines: string[]) => `package main\n\nimport "testing"\n\n${lines.join("\n")}\n`;

test("the functions of a file, whatever its strings and comments hold", () => {
  const text = file(
    'var text = `\nfunc TestRaw(t *testing.T) {}\n` + "func TestText() {"',
    "/*\nfunc TestComment(t *testing.T) {}\n*/",
    "var f = func(n int) error { return nil }",
    "type T struct{ g func(int) }",
    "func (T) TestMethod(t *testing.T) {}",
    "func Map[K comparable](m map[K]struct{}, /* none */ r rune) (n int) { return '{' }",
    "func last() {",
  );
  expect(functionsOf(text).map(({ name, line }) => [name, line])).toEqual([
    ["Map", 14],
    ["last", 15],
  ]);
  expect(functionsOf(text)[0]).toMatchObject({
    generic: true,
    returns: true,
    parameters: "mmap[K]struct{},rrune",
  });
});

test("what go test runs of a file, in its order, with an example's output", () => {
  const text = file(
    "func ExampleAdd() {",
    "	add() // not this",
    "	// Output: 3",
    "	//  four",
    "	//",
    "	//",
    "	//go:noinline",
    "	// five",
    "}",
    "func Example_any() { /* unordered output:",
    "b",
    "a */ }",
    "func ExampleNothing() {",
    "	// OUTPUT:",
    "}",
    "func ExampleCompiled() { // no output",
    "}",
    "func TestA(*testing.T) {}",
    "func Test_b(t *testing.T,) {}",
    "func FuzzC(f *testing.F) {}",
    "func Testify(n int) {}",
    "func Examples() {}",
    "func BenchmarkD(b *testing.B) {}",
  );
  expect(declaredTests(text).map(({ line: _, ...rest }) => rest)).toEqual([
    { name: "ExampleAdd", kind: "example", output: "3\n four\n\nfive", unordered: false },
    { name: "Example_any", kind: "example", output: "b\na", unordered: true },
    { name: "ExampleNothing", kind: "example", output: "", unordered: false },
    { name: "TestA", kind: "test" },
    { name: "Test_b", kind: "test" },
    { name: "FuzzC", kind: "fuzz" },
  ]);
});

test("what go test refuses is refused in its words", () => {
  const problem = (...lines: string[]) => declaredTests(file(...lines))[0]?.problem;
  expect(problem("func TestX() {}")).toBe(
    "wrong signature for TestX, must be: func TestX(t *testing.T)",
  );
  expect(problem("func FuzzX(t *testing.T) {}")).toBe(
    "wrong signature for FuzzX, must be: func FuzzX(f *testing.F)",
  );
  expect(problem("func TestX[T any](t *testing.T) {}")).toBe(
    "wrong signature for TestX, test functions cannot have type parameters",
  );
  expect(problem("func TestMain(m *testing.M) {}")).toBe("TestMain is not available here");
  expect(problem("func TestMain(t *testing.T) {}")).toBeUndefined();
  expect(problem("func Fuzzx(f *testing.F) {}")).toBe(
    "Fuzzx has malformed name: first letter after 'Fuzz' must not be lowercase",
  );
  expect(problem("func ExampleX(n int) {}")).toBe("ExampleX should be niladic");
  expect(problem("func ExampleX() int { return 1 }")).toBe("ExampleX should return nothing");
  expect(problem("func ExampleX() {", "	// Output: 1", "", "	// that was it", "}")).toBe(
    "output comment block must be the last comment block",
  );
  expect(problem("func ExampleX() {", "	// Output: 1", "", "	// Output: 2", "}")).toBe(
    "there can only be one output comment block per example",
  );
});
