# A program for 64 bits: a register holds more than 32.
        .attribute arch, "rv64gc"
        .data
newline:
        .asciz "\n"

        .text
        li s0, 1
        li s1, 10
power:  slli s0, s0, 6          # times 64
        addi s1, s1, -1
        bnez s1, power
        addi s0, s0, -1         # 2 to the power of 60, less 1

        # No call prints more than 32 bits: digit by digit, from the last.
        addi sp, sp, -32
        addi t0, sp, 31
        sb zero, 0(t0)
        li t1, 10
digit:  remu t2, s0, t1
        addi t2, t2, '0'
        addi t0, t0, -1
        sb t2, 0(t0)
        divu s0, s0, t1
        bnez s0, digit
        mv a0, t0
        li a7, 4                # PrintString
        ecall
        la a0, newline
        ecall
        li a7, 10               # Exit
        ecall
