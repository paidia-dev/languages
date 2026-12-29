# The parts of a hike become the marks on its way: how far is each
# hut from the start?
        .data
huts:   .word 5, 9, 4, 6

        .text
        la s0, huts
        li s1, 4                # how many are left
        li s2, 0
next:   lw t0, 0(s0)
        add s2, s2, t0
        sw s2, 0(s0)
        addi s0, s0, 4
        addi s1, s1, -1
        bnez s1, next

        mv a0, s2
        li a7, 1                # PrintInt
        ecall
        li a7, 10               # Exit
        ecall
