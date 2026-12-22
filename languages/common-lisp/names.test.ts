import { describe, expect, it } from "vitest";
import { definitions, locals } from "./names.ts";
import { type Datum, read } from "./reader.ts";

const all = (text: string) =>
  definitions(text).map(({ kind, signature }) => `${kind} ${signature}`);

describe("definitions", () => {
  it("knows functions, macros and variables, with what they say of themselves", () => {
    const text =
      '(defun half (n &optional\n (by 2)) "Half." (/ n by))\n(defmacro my-if (c a) `(if ,c ,a))\n(defvar *x* "a" "An x.")\n(progn (defconstant +k+ 1))\n(setf y 2)';
    expect(all(text)).toEqual([
      "function (half n &optional (by 2))",
      "macro (my-if c a)",
      "variable *x*",
      "constant +k+",
      "variable y",
    ]);
    const [half, , x] = definitions(text);
    expect(half?.documentation).toBe("Half.");
    expect(x?.documentation).toBe("An x.");
  });

  it("knows what classes and structures define", () => {
    expect(all("(defclass shape () ((side :initarg :side :accessor side-of) name))")).toEqual([
      "class shape",
      "accessor (side-of shape)",
    ]);
    expect(all('(defstruct point "A point." x (y 0))')).toEqual([
      "structure point",
      "function (make-point &key x y)",
      "function (copy-point point)",
      "function (point-p object)",
      "accessor (point-x point)",
      "accessor (point-y point)",
    ]);
    expect(
      all(
        "(defstruct (node (:conc-name n-) (:constructor new (v)) (:copier nil) (:predicate nil)) v)",
      ),
    ).toEqual(["structure node", "function (new &key v)", "accessor (n-v node)"]);
  });
});

it("knows the names bound around the cursor", () => {
  const text =
    "(defun f (a &key (b 1)) (let ((c 2)) (loop for d in a do (print d))) (let ((e 1)) e))";
  const [form] = read(text).forms;
  expect(locals(form as Datum, text.indexOf("(print") + 3).map((atom) => atom.text)).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
});
