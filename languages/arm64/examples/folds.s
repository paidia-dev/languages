// Fold a strip of paper in half three times, always to the same side,
// and open it. Which folds are valleys (V), and which are hills (A)?
        .text
        mov     w0, #3              // how often: change it, up to 5
        mov     w1, #'V'
        bl      fold
        mov     x1, #'\n'
        msr     console, x1
        hlt     #0

// Writes the folds of w0 times: those of one time less come before
// the middle fold, w1, and again behind it, with a hill in theirs.
fold:   cbz     w0, none
        stp     x0, x30, [sp, #-32]!
        str     x1, [sp, #16]
        sub     w0, w0, #1
        mov     w1, #'V'
        bl      fold
        ldr     x1, [sp, #16]
        msr     console, x1         // the middle one
        ldr     x0, [sp]
        sub     w0, w0, #1
        mov     w1, #'A'
        bl      fold
        ldp     x0, x30, [sp], #32
none:   ret
