# A recursive function: it keeps what it needs after a call on the stack.
        .text
        .globl main
factorial:                      # a0! in a0
        li t0, 2
        blt a0, t0, one
        addi sp, sp, -16        # a multiple of 16
        sw ra, 12(sp)
        sw a0, 8(sp)
        addi a0, a0, -1
        call factorial
        lw t1, 8(sp)
        mul a0, a0, t1
        lw ra, 12(sp)
        addi sp, sp, 16
        ret
one:    li a0, 1
        ret

main:   li a0, 10
        call factorial
        li a7, 1                # PrintInt
        ecall
        li a7, 10               # Exit
        ecall
