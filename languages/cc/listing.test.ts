import type { Item } from "@paidia/protocol";
import { describe, expect, it } from "vitest";
import { llvmIr, preprocessed, wasmText } from "./listing.ts";
import { Source } from "./source.ts";

const SOURCE = new Source(
  "c",
  "#include <stdio.h>\n#define N 2\nint twice(int a) {\n  return N * a;\n}\n",
);

/** The text, and from each mapped line the document's line it comes from (both from 1). */
const read = (item: Item) => {
  const { text, mappings } = item.data as {
    text: string;
    mappings: { from: { start: { line: number } }; to: { start: { line: number } } }[];
  };
  return {
    text,
    lines: mappings.map(({ from, to }) => [from.start.line + 1, to.start.line + 1]),
  };
};

describe("llvmIr", () => {
  it("shows the reader's functions and what they name, without metadata", () => {
    const output = `; ModuleID = 'main.c'
source_filename = "main.c"
target triple = "wasm32-unknown-wasip1"

%struct.unused = type { i32 }
@.str = private constant [2 x i8] c"a\\00", align 1
@.other = private constant [2 x i8] c"b\\00", align 1

; Function Attrs: nounwind
define i32 @twice(i32 %0) local_unnamed_addr #0 !dbg !5 {
  %2 = shl i32 %0, 1, !dbg !6
  %3 = call i32 @puts(ptr @.str) #2, !dbg !7
  ret i32 %2, !dbg !6
}

declare i32 @puts(ptr) #1

define linkonce i32 @inlined() #0 !dbg !9 {
  ret i32 0, !dbg !10
}

attributes #0 = { nounwind }
!1 = !DIFile(filename: "main.c", directory: "/")
!2 = !DIFile(filename: "lib.h", directory: "/")
!5 = distinct !DISubprogram(name: "twice", scope: !1, file: !1, line: 3)
!6 = !DILocation(line: 4, column: 3, scope: !5)
!7 = !DILocation(line: 9, column: 3, scope: !9, inlinedAt: !6)
!9 = distinct !DISubprogram(name: "inlined", scope: !2, file: !2, line: 8)
!10 = !DILocation(line: 9, column: 3, scope: !9)
`;
    expect(read(llvmIr(output, SOURCE))).toEqual({
      text: `target triple = "wasm32-unknown-wasip1"

@.str = private constant [2 x i8] c"a\\00", align 1

define i32 @twice(i32 %0) local_unnamed_addr {
  %2 = shl i32 %0, 1
  %3 = call i32 @puts(ptr @.str)
  ret i32 %2
}

declare i32 @puts(ptr)

; 1 function of the library not shown
`,
      lines: [
        [5, 3],
        [6, 4],
      ],
    });
  });
});

describe("wasmText", () => {
  it("shows the reader's functions and data, each instruction with its line", () => {
    const output = `	.file	"main.c"
	.functype	twice (i32) -> (i32)
	.functype	unused () -> ()
	.section	.text.twice,"",@
	.globl	twice                           # -- Begin function twice
	.type	twice,@function
twice:                                  # @twice
.Lfunc_begin0:
	.file	1 "/" "main.c"
	.loc	1 3 0                           # main.c:3:0
	.functype	twice (i32) -> (i32)
# %bb.0:
	.loc	1 4 10 prologue_end             # main.c:4:10
	local.get	0
	i32.const	1
	i32.shl
	end_function
.Lfunc_end0:
	.section	.text.inlined,"G",@,inlined,comdat
	.type	inlined,@function
inlined:                                # @inlined
	.loc	2 8 0                           # lib.h:8:0
	.functype	inlined () -> ()
	end_function
	.section	.debug_abbrev,"",@
	.int8	1
`;
    const { text, lines } = read(wasmText(output, SOURCE));
    expect(text).toBe(`twice:
    .functype   twice (i32) -> (i32)
    local.get   0
    i32.const   1
    i32.shl
    end_function

# 1 function of the library not shown
`);
    expect(lines).toEqual([
      [2, 3],
      [3, 4],
    ]);
  });
});

describe("preprocessed", () => {
  it("shows the reader's lines and counts a header's", () => {
    const output = `# 1 "main.c"
# 1 "<built-in>" 1
# 1 "main.c" 2
# 1 "/sysroot/include/wasm32-wasip1/stdio.h" 1 3
int puts(const char *);

int getchar(void);
# 2 "main.c" 2

int twice(int a) {
  return 2 * a;
}
`;
    expect(read(preprocessed(output, SOURCE, "c"))).toEqual({
      text: "// <stdio.h>: 2 lines\n\nint twice(int a) {\n  return 2 * a;\n}\n",
      lines: [
        [3, 3],
        [4, 4],
        [5, 5],
      ],
    });
  });
});
