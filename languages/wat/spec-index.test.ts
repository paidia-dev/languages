import { expect, test } from "vitest";
import { summarise } from "./summaries.ts";
import { readIndex, readMacros } from "./spec-index.ts";

const macros = String.raw`
.. |I32| mathdef:: \xref{syntax/types}{syntax-numtype}{\K{i\scriptstyle32}}
.. |ADD| mathdef:: \xref{syntax/instructions}{syntax-instr-numeric}{\K{add}}
.. |MEMORYCOPY| mathdef:: \xref{syntax/instructions}{syntax-instr-memory}{\K{memory{.}copy}}
.. |END| mathdef:: \xref{syntax/instructions}{syntax-instr-control}{\K{end}}
`;
const index = String.raw`
    Instruction(1.0, r'\I32.\ADD', r'\hex{6A}', r'[\I32~\I32] \to [\I32]', r'valid-binop'),
    Instruction(2.0, r'\MEMORYCOPY~x~y', r'\hex{FC}~\hex{0A}', r'[at_1~at_2~at] \to []', r'v'),
    Instruction(1.0, r'\END', r'\hex{0B}'),
`;

test("rows of the standard's index, in plain text", () => {
  expect(readIndex(index, readMacros(macros))).toEqual([
    { name: "i32.add", immediates: "", opcode: "6A", type: "[i32 i32] -> [i32]", since: 1 },
    {
      name: "memory.copy",
      immediates: "x y",
      opcode: "FC 0A",
      type: "[address address address] -> []",
      since: 2,
    },
    { name: "end", immediates: "", opcode: "0B", since: 1 },
  ]);
});

test("a line for a name of each shape, none for another", () => {
  for (const name of ["i32.add", "f32x4.max", "i64.load8_s", "memory.copy", "br_on_cast", "end"])
    expect(summarise(name)).toMatch(/\.$/);
  expect(summarise("i32.frobnicate")).toBeUndefined();
});
