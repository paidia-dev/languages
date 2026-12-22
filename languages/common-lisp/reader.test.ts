import { describe, expect, it } from "vitest";
import { type Datum, listAt, nameOf, operatorOf, read } from "./reader.ts";

const texts = (text: string) => read(text).forms.map(({ start, end }) => text.slice(start, end));
const messages = (text: string) =>
  read(text).errors.map(({ start, message }) => `${start} ${message}`);

describe("read", () => {
  it("finds the forms between comments", () => {
    expect(texts('; one\n(a "x)" b) #| #| in |# out |# foo\n#\\) (c)')).toEqual([
      '(a "x)" b)',
      "foo",
      "#\\)",
      "(c)",
    ]);
    expect(texts("|a b| c\\ d 'q `(a ,b ,@c)")).toEqual(["|a b|", "c\\ d", "'q", "`(a ,b ,@c)"]);
  });

  it("reads what begins with #", () => {
    expect(
      texts(
        '#\'car #(1 2) #2A((1) (2)) #:g #+sbcl (x y) #-sbcl z #x1F #*101 #p"a" #\\Space #1=(a)',
      ),
    ).toEqual([
      "#'car",
      "#(1 2)",
      "#2A((1) (2))",
      "#:g",
      "#+sbcl (x y)",
      "#-sbcl z",
      "#x1F",
      "#*101",
      '#p"a"',
      "#\\Space",
      "#1=(a)",
    ]);
  });

  it("says what is not closed, and what closes nothing", () => {
    expect(messages("(a (b (c)")).toEqual(["0 This parenthesis is not closed"]);
    expect(messages("(a))\n(b)")).toEqual(["3 This parenthesis closes nothing"]);
    expect(messages('(a "b)')).toEqual(['3 This string is not closed: " is missing']);
    expect(messages("#| a")).toEqual(["0 This comment is not closed: |# is missing"]);
    expect(messages("(a ')")).toEqual(["3 Nothing comes after '"]);
    expect(messages(`a ${"(".repeat(100_000)}`)).toEqual([
      "1002 More than 1000 lists are around this one",
    ]);
  });
});

it("names symbols as Common Lisp does", () => {
  const name = (text: string) => nameOf(read(text).forms[0] as Datum & { type: "atom" });
  expect(name("foo")).toEqual({ name: "FOO" });
  expect(name("|Foo|")).toEqual({ name: "Foo" });
  expect(name("mac|ro|le\\t")).toEqual({ name: "MACroLEt" });
  expect(name(":key")).toEqual({ name: "KEY", package: "KEYWORD" });
  expect(name("ext:quit")).toEqual({ name: "QUIT", package: "EXT" });
  expect(name("si::x")).toEqual({ name: "X", package: "SI" });
  expect(name("#:g")).toEqual({ name: "G" });
});

it("finds the list at the cursor", () => {
  const text = "(let ((x 1)) (when x (print x)))";
  const [form] = read(text).forms;
  const at = (offset: number) => operatorOf(listAt(form as Datum, offset));
  expect(at(2)).toBe("LET");
  expect(at(15)).toBe("WHEN");
  expect(at(24)).toBe("PRINT");
});
