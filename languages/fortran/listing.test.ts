import { expect, test } from "vitest";
import { hlfir, syntaxTree } from "./listing.ts";

test("the tree has a node for each line, as deep as its bars", () => {
  const output = `======================== Flang: parse tree dump ========================
Program -> ProgramUnit -> MainProgram
| ProgramStmt -> Name = 'p'
| SpecificationPart
| | ImplicitPart -> 
| ExecutionPart -> Block
ProgramUnit -> Module
`;
  expect(syntaxTree(output).data).toEqual({
    label: "Program",
    children: [
      {
        label: "ProgramUnit -> MainProgram",
        children: [
          { label: "ProgramStmt -> Name = 'p'" },
          { label: "SpecificationPart", children: [{ label: "ImplicitPart" }] },
          { label: "ExecutionPart -> Block" },
        ],
      },
      { label: "ProgramUnit -> Module" },
    ],
  });
});

test("Flang's own language is shown without what describes the machine and the types", () => {
  const output = `module attributes {dlti.dl_spec = #dlti.dl_spec<!llvm.ptr = dense<32> : vector<4xi64>>, llvm.target_triple = "wasm32-wasip1"} {
  func.func @_QQmain() attributes {fir.bindc_name = "P"} {
    return
  }
  fir.global linkonce_odr @_QM__fortran_type_infoE.n.x constant : !fir.char<1> {
    %0 = fir.string_lit "x"(1) : !fir.char<1>
    fir.has_value %0 : !fir.char<1>
  }
  fir.global @_QMmEk : i32 {
    fir.has_value %c3_i32 : i32
  }
  func.func private @nope() attributes {fir.bindc_name = "nope"}
}
`;
  expect((hlfir(output).data as { text: string }).text).toBe(`module {
  func.func @_QQmain() attributes {fir.bindc_name = "P"} {
    return
  }
  fir.global @_QMmEk : i32 {
    fir.has_value %c3_i32 : i32
  }
  func.func private @nope() attributes {fir.bindc_name = "nope"}
}
`);
});
