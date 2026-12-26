// The sum of a table of numbers. The sum prints as one digit.
        .text
        adr     x1, table
        mov     x2, #4              // how many are left
        mov     x0, #0
next:   ldr     w3, [x1], #4
        add     x0, x0, x3
        subs    x2, x2, #1
        b.ne    next

        adr     x1, total
        str     w0, [x1]
        add     x4, x0, #'0'
        msr     console, x4
        hlt     #0

        .data
table:  .word   3, 1, 4, 1
total:  .word   0
