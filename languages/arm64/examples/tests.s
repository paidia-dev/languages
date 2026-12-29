// How many blocks does a taxi drive? As many as there are to the
// side, and as many as there are up or down.
        .text
        adr     x1, from
        ldp     w2, w3, [x1]
        ldp     w4, w5, [x1, #8]
        subs    w2, w4, w2
        cneg    w2, w2, mi          // without its sign, and with no jump
        subs    w3, w5, w3
        cneg    w3, w3, mi
        add     w0, w2, w3

        adr     x1, blocks
        str     w0, [x1]
        add     x4, x0, #'0'
        msr     console, x4
        hlt     #0

        .data
from:   .word   2, 7
to:     .word   5, 3
blocks: .word   0
