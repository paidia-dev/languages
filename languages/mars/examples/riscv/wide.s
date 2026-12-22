# A program for 64 bits: a register holds more than 32.
        .attribute arch, "rv64gc"
        .data
product:
        .dword 0

        .text
        li s0, 1                # the product so far
        li s1, 20
next:   mul s0, s0, s1
        addi s1, s1, -1
        bnez s1, next

        la t0, product
        sd s0, 0(t0)
        mv a0, s0               # 20!, the largest that fits in 64 bits
        li a7, 1                # PrintInt
        ecall
        li a0, '\n'
        li a7, 11               # PrintChar
        ecall
        li a7, 10               # Exit
        ecall
