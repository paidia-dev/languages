# A load from where nothing is: the program stops there.
        .text
        li t0, 0
        lw t1, 0(t0)
        li a7, 10
        ecall
