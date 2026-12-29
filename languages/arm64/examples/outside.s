// The kilometres of a week, but the loop counts eight days: behind
// the last one the memory ends.
        .text
        adr     x1, week
        mov     x2, #0
        mov     x3, #8              // one more than there are
day:    ldr     x0, [x1], #8
        add     x2, x2, x0
        subs    x3, x3, #1
        b.ne    day
        hlt     #0

        .data
week:   .quad   5, 0, 8, 3, 0, 12, 21
