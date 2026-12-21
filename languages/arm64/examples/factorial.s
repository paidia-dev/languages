// Factorials by recursion: each call keeps its n on the stack.
        .text
        mov     x19, #1
loop:   mov     x0, x19
        bl      factorial
        bl      print
        add     x19, x19, #1
        cmp     x19, #10
        b.le    loop
        hlt     #0

// x0 = x0!
factorial:
        cmp     x0, #1
        b.ls    one
        stp     x0, x30, [sp, #-16]!
        sub     x0, x0, #1
        bl      factorial
        ldp     x1, x30, [sp], #16
        mul     x0, x0, x1
        ret
one:    mov     x0, #1
        ret

// Prints x0 in decimal and ends the line.
print:  mov     x2, #10
        adr     x3, digits_end
        mov     x4, x3
digit:  udiv    x5, x0, x2
        msub    x6, x5, x2, x0      // the remainder: x0 - x5 * 10
        add     x6, x6, #'0'
        strb    w6, [x4, #-1]!
        mov     x0, x5
        cbnz    x0, digit
put:    ldrb    w6, [x4], #1
        msr     console, x6
        cmp     x4, x3
        b.ne    put
        mov     x6, #'\n'
        msr     console, x6
        ret

        .bss
digits: .space 24
digits_end:
