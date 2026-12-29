// The letters of a word walk to their places. Open Diagram,
// and press Next: x0 goes along the word, a pair at a time.
        .data
word:   .ascii  "SPARKLE\n"
        .equ    letters, . - word - 1

        .text
        mov     x9, #letters        // rounds
print:  mov     x0, #1              // write the word
        ldr     x1, =word
        mov     x2, #letters + 1
        mov     x8, #64
        svc     #0

        ldr     x0, =word
        subs    x9, x9, #1
        mov     x3, x9              // pairs in this round
        b.eq    done
pair:   ldrb    w1, [x0]
        ldrb    w2, [x0, #1]
        cmp     w1, w2
        csel    w4, w1, w2, lo      // the smaller, with no jump
        csel    w5, w2, w1, lo      // the larger
        strb    w4, [x0], #1
        strb    w5, [x0]
        subs    x3, x3, #1
        b.ne    pair
        b       print

done:   mov     x0, #0              // exit
        mov     x8, #93
        svc     #0
