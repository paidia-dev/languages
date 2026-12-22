import { expect, test } from "vitest";
import { completion, hover } from "./editor.ts";
import type { Reference } from "./reference.ts";
import { reference } from "./reference.ts";

/** As LLVM's language reference is written. */
const LANGREF = `### Parameter Attributes

(noalias)=

\`noalias\`
:   This is {ref}\`based <pointeraliasing>\` on
    the argument.

    And more.

## Type System

\`i\`
:   An integer constraint.

#### '\`add\`' Instruction

##### Syntax:

\`\`\`
<result> = add <ty> <op1>, <op2>          ; yields ty:result
\`\`\`

##### Overview:

The '\`add\`' instruction returns the sum of its two operands.

##### Semantics:

The result is modulo 2{sup}\`n\`.

##### Example:

#### '\`llvm.memcpy\`' Intrinsic

##### Syntax:

This is an overloaded intrinsic.

\`\`\`
declare void @llvm.memcpy.p0.p0.i32(ptr <dest>, ptr <src>,
                                    i32 <len>, i1 <isvolatile>)
\`\`\`

##### Overview:

It copies a block of memory.
`;
const known: Reference = reference(LANGREF);

test("the reference's texts, without its markup", () => {
  expect(known).toEqual({
    instructions: {
      add: {
        syntax: "<result> = add <ty> <op1>, <op2>          ; yields ty:result",
        text: "The `add` instruction returns the sum of its two operands.\n\nThe result is modulo 2^n.",
      },
    },
    intrinsics: {
      "llvm.memcpy": {
        syntax:
          "declare void @llvm.memcpy.p0.p0.i32(ptr <dest>, ptr <src>, i32 <len>, i1 <isvolatile>)",
        text: "It copies a block of memory.",
      },
    },
    words: { noalias: "This is based on the argument.\n\nAnd more." },
  });
});

const TEXT = `define i32 @f(i32 %x) {
start:
  %y = add nsw i32 %x, 1
  call void @llvm.memcpy.p0.p0.i64(ptr null, ptr null, i64 0, i1 false)
  br label %s
  ret i32 %
}`;
const checked = {
  problems: [],
  functions: [
    {
      name: "@f",
      type: "i32 (i32)",
      range: [0, 0, 6, 1] as [number, number, number, number],
      values: [
        ["%x", "i32", 0, 14],
        ["%y", "i32", 2, 2],
      ] as [string, string, number, number][],
      blocks: [],
    },
  ],
};

test("hover: an instruction, a flag, an intrinsic by its name without types, a value", () => {
  const at = (line: number, character: number) =>
    hover(TEXT, { line, character }, known, checked) ?? "";
  expect(at(2, 8)).toContain("sum of its two operands");
  expect(at(2, 12)).toContain("No signed wrap");
  expect(at(3, 20)).toContain("copies a block");
  expect(at(2, 20)).toContain("i32 %x");
  expect(at(5, 7)).toContain("32 bits");
});

test("completion: after a sign the names that fit, else what may stand there", () => {
  const at = (line: number, character: number) =>
    completion(TEXT, { line, character }, known, checked).map(({ label }) => label);
  expect(at(4, 13)).toEqual(["%start"]);
  expect(at(5, 11)).toEqual(["%x", "%y"]);
  expect(at(2, 9)).toContain("add");
  expect(at(2, 14)).toEqual(expect.arrayContaining(["nuw", "i32"]));
});
