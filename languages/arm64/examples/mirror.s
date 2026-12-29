// Half a butterfly is in the memory. `rbit` turns the bits of a row
// round, and there is the other half. Draw something else.
        .text
        adr     x1, half
        mov     w7, #9              // rows
row:    ldrb    w0, [x1], #1
        bl      draw                // the left side, as it is
        rbit    w0, w0              // the last bit comes first,
        lsr     w0, w0, #24         // and down to the lowest eight
        bl      draw                // the right side
        mov     x2, #'\n'
        msr     console, x2
        subs    w7, w7, #1
        b.ne    row
        hlt     #0

// Draws the eight bits of w0: a block for a 1, a space for a 0
draw:   mov     w4, #0x80
bit:    tst     w0, w4
        mov     w2, #' '
        mov     w3, #0x2588         // █
        csel    w2, w2, w3, eq
        msr     console, x2
        msr     console, x2
        lsr     w4, w4, #1
        cbnz    w4, bit
        ret

        .data
half:   .byte   0b00000010
        .byte   0b01110001
        .byte   0b11111101
        .byte   0b11111111
        .byte   0b01111111
        .byte   0b00011111
        .byte   0b00111111
        .byte   0b01111101
        .byte   0b00111001
