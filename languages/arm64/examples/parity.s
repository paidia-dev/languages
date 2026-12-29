// Three disks and a fourth with their exclusive or. Then the second
// disk breaks: the other three still know what was on it.
// `.mverify` compares the memory with what it should hold at the end.
        .text
        ldr     x1, first
        ldr     x2, second
        ldr     x3, third
        eor     x4, x1, x2
        eor     x4, x4, x3          // what the fourth disk keeps
        adr     x0, fourth
        str     x4, [x0]

        adr     x0, second          // the second is lost
        str     xzr, [x0]
        mov     x2, #0

        eor     x5, x1, x3
        eor     x5, x5, x4          // and is here again
        str     x5, [x0]
        hlt     #0

        .data
first:  .ascii  "Photos  "
second: .ascii  "Letters "
third:  .ascii  "Music   "
fourth: .quad   0

        .mverify second, 0x7474654c, 0x20737265   // the bytes of "Letters "
