# The sum of a table of numbers.
        .data
table:  .word 3, 1, 4, 1
total:  .word 0

        .text
        la s0, table
        li s1, 4                # how many are left
        li s2, 0
next:   lw t0, 0(s0)
        add s2, s2, t0
        addi s0, s0, 4
        addi s1, s1, -1
        bnez s1, next

        la t1, total
        sw s2, 0(t1)
        mv a0, s2
        li a7, 1                # PrintInt
        ecall
        li a7, 10               # Exit
        ecall
