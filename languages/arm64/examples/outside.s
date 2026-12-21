// The loop goes one number too far: after the last one the memory ends.
        .text
        adr     x1, numbers
        mov     x2, #0
        mov     x3, #9              // one more than there are
loop:   ldr     x0, [x1], #8
        add     x2, x2, x0
        subs    x3, x3, #1
        b.ne    loop
        hlt     #0

        .data
numbers: .quad 1, 2, 3, 4, 5, 6, 7, 8
