// Sorts eight numbers in place. Look at Memory, and at the checks:
// `.mverify` compares the memory with what it should hold at the end.
count = 8

        .text
        adr     x0, numbers
        mov     x1, #1              // the numbers before this one are in order
insert: ldrsw   x2, [x0, x1, lsl #2]
        mov     x3, x1
shift:  sub     x4, x3, #1
        ldrsw   x5, [x0, x4, lsl #2]
        cmp     x5, x2
        b.le    place
        str     w5, [x0, x3, lsl #2]
        mov     x3, x4
        cbnz    x3, shift
place:  str     w2, [x0, x3, lsl #2]
        add     x1, x1, #1
        cmp     x1, #count
        b.lt    insert
        hlt     #0

        .data
numbers: .word 42, -7, 19, 3, 88, 0, -21, 5

        .mverify numbers, -21, -7, 0, 3, 5, 19, 42, 88
