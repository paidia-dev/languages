import { expect, test } from "vitest";
import { layouts } from "./layout.ts";
import { Source } from "./source.ts";

const SOURCE = new Source(
  "cpp",
  `struct Shape { virtual ~Shape(); char layer; };
struct Row : Shape {
  double *cells[40];
  union { int i; float f; };
  unsigned open : 1;
};
typedef union { int i; char c[4]; } value;
`,
);

/** Nodes as clang writes them, those that say nothing here left out. */
const IR = `define void @f() { ret void }
!1 = !DIFile(filename: "main.cpp", directory: "/")
!2 = !DIFile(filename: "lib.h", directory: "/")
!3 = !DIBasicType(name: "char", size: 8, encoding: DW_ATE_signed_char)
!4 = !DIBasicType(name: "double", size: 64, encoding: DW_ATE_float)
!5 = !DIBasicType(name: "int", size: 32, encoding: DW_ATE_signed)
!6 = !DIBasicType(name: "float", size: 32, encoding: DW_ATE_float)
!10 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "Row", file: !1, line: 2, size: 1408, elements: !11, vtableHolder: !20)
!11 = !{!12, !13, !16, !19}
!12 = !DIDerivedType(tag: DW_TAG_inheritance, scope: !10, baseType: !20, flags: DIFlagPublic, extraData: i32 0)
!13 = !DIDerivedType(tag: DW_TAG_member, name: "cells", scope: !10, file: !1, line: 3, baseType: !14, size: 1280, offset: 64)
!14 = !DICompositeType(tag: DW_TAG_array_type, baseType: !15, size: 1280, elements: !30)
!15 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: !4, size: 32)
!16 = !DIDerivedType(tag: DW_TAG_member, scope: !10, file: !1, line: 4, baseType: !17, size: 32, offset: 1344)
!17 = distinct !DICompositeType(tag: DW_TAG_union_type, scope: !10, file: !1, line: 4, size: 32, flags: DIFlagExportSymbols, elements: !18)
!18 = !{!40, !41}
!19 = !DIDerivedType(tag: DW_TAG_member, name: "open", scope: !10, file: !1, line: 5, baseType: !5, size: 1, offset: 1376, flags: DIFlagBitField)
!20 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "Shape", file: !1, line: 1, size: 64, elements: !21, vtableHolder: !20)
!21 = !{!22, !23, !24}
!22 = !DIDerivedType(tag: DW_TAG_member, name: "_vptr$Shape", scope: !1, file: !1, baseType: !25, size: 32, flags: DIFlagArtificial)
!23 = !DIDerivedType(tag: DW_TAG_member, name: "layer", scope: !20, file: !1, line: 1, baseType: !3, size: 8, offset: 32)
!24 = !DISubprogram(name: "~Shape", scope: !20, file: !1, line: 1)
!25 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: null, size: 32)
!30 = !{!31}
!31 = !DISubrange(count: 40)
!40 = !DIDerivedType(tag: DW_TAG_member, name: "i", scope: !17, file: !1, line: 4, baseType: !5, size: 32)
!41 = !DIDerivedType(tag: DW_TAG_member, name: "f", scope: !17, file: !1, line: 4, baseType: !6, size: 32)
!50 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "library", file: !2, line: 1, size: 32, elements: !18)
!51 = !DIDerivedType(tag: DW_TAG_typedef, name: "value", file: !1, line: 7, baseType: !52)
!52 = distinct !DICompositeType(tag: DW_TAG_union_type, file: !1, line: 7, size: 32, elements: !53)
!53 = !{!54, !55}
!54 = !DIDerivedType(tag: DW_TAG_member, name: "i", scope: !52, file: !1, line: 7, baseType: !5, size: 32)
!55 = !DIDerivedType(tag: DW_TAG_member, name: "c", scope: !52, file: !1, line: 7, baseType: !56, size: 32)
!56 = !DICompositeType(tag: DW_TAG_array_type, baseType: !3, size: 32, elements: !57)
!57 = !{!58}
!58 = !DISubrange(count: 4)
`;

const items = layouts(IR, SOURCE, (file) => SOURCE.holds(file));

test("the members of each type of the reader's, with those of its base and what lies between", () => {
  expect(items.map(({ text }) => text)).toEqual([
    `struct Shape: 8 bytes, 3 bytes of padding.
0: vtable, pointer, 4 bytes
4: layer, char, 1 byte
5: 3 bytes of padding`,
    `struct Row: 176 bytes, 6 bytes and 7 bits of padding.
0: vtable, pointer, 4 bytes
4: layer, char, 1 byte
5: 3 bytes of padding
8: cells, double *[40], 160 bytes
168: i | f, union, 4 bytes
172: open, int, 1 bit
172: 3 bytes and 7 bits of padding`,
    `union in Row: 4 bytes, shared by its members.
0: i, int, 4 bytes
0: f, float, 4 bytes`,
    `union value: 4 bytes, shared by its members.
0: i, int, 4 bytes
0: c, char[4], 4 bytes`,
  ]);
});

test("a member leads to its name in the code, and a long array is drawn by its ends", () => {
  const row = items[1];
  expect(row?.areas?.map(({ label, ranges }) => [label, ranges[0]?.start, ranges[0]?.end])).toEqual(
    [
      ["layer, char, 1 byte, from byte 4", { line: 0, character: 38 }, { line: 0, character: 43 }],
      [
        "cells, double *[40], 160 bytes, from byte 8",
        { line: 2, character: 10 },
        { line: 2, character: 15 },
      ],
      [
        "i | f, union, 4 bytes, from byte 168",
        { line: 3, character: 2 },
        { line: 3, character: 28 },
      ],
      ["open, int, 1 bit, from byte 172", { line: 4, character: 11 }, { line: 4, character: 15 }],
    ],
  );
  expect(row?.data).toContain("38 rows more");
  expect(layouts("", SOURCE, () => true)[0]).toMatchObject({ kind: "text/plain" });
});
