# The square root of 2 by Newton's method, in double precision.
        .data
number: .double 2.0
half:   .double 0.5

        .text
        fld ft0, number, t0
        fld ft1, half, t0
        fmv.d fa0, ft0          # the first guess
        li s0, 5                # rounds
again:  fdiv.d ft2, ft0, fa0
        fadd.d ft2, ft2, fa0
        fmul.d fa0, ft2, ft1    # the mean of x and 2 / x
        li a7, 3                # PrintDouble
        ecall
        li a0, '\n'
        li a7, 11               # PrintChar
        ecall
        addi s0, s0, -1
        bnez s0, again
        li a7, 10               # Exit
        ecall
