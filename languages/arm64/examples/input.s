// How warm is it? Ask a cricket: count its chirps in eight seconds,
// and add five.
        .text
        adr     x1, question
        bl      print

        mov     x2, #0              // the number so far
        mov     x3, #10
read:   mrs     x0, console         // the next key, 0 when there is none
        sub     x0, x0, #'0'
        cmp     x0, #9
        b.hi    warm                // no digit: the number has ended
        madd    x2, x2, x3, x0      // ten times as much, and the digit
        b       read

warm:   add     x2, x2, #5
        udiv    x4, x2, x3          // the tens
        msub    x5, x4, x3, x2      // and what they leave
        add     x4, x4, #'0'
        add     x5, x5, #'0'
        msr     console, x4
        msr     console, x5
        adr     x1, degrees
        bl      print
        hlt     #0

// Prints the text at x1, up to its 0.
print:  ldrb    w0, [x1], #1
        cbz     w0, printed
        msr     console, x0
        b       print
printed: ret

        .data
question: .asciz "How many chirps in 8 seconds?\n"
degrees: .asciz " degrees Celsius\n"
