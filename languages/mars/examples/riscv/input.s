# Counts the lines and the characters of the input, and prints the program's arguments.
        .eqv SIZE, 64
        .data
buffer: .space SIZE
lines:  .asciz " lines, "
chars:  .asciz " characters\n"

        .text
        mv s0, a0               # how many arguments there are
        mv s1, a1               # the addresses of their texts
arguments:
        beqz s0, input
        lw a0, 0(s1)
        li a7, 4                # PrintString
        ecall
        li a0, '\n'
        li a7, 11               # PrintChar
        ecall
        addi s1, s1, 4
        addi s0, s0, -1
        j arguments

input:  li s2, 0                # lines
        li s3, 0                # characters
read:   li a0, 0                # from the input
        la a1, buffer
        li a2, SIZE
        li a7, 63               # Read
        ecall
        beqz a0, done           # the input has ended
        add s3, s3, a0
        la t0, buffer
        add t1, t0, a0
count:  lbu t2, 0(t0)
        addi t2, t2, -10        # 0 for the end of a line
        seqz t2, t2
        add s2, s2, t2
        addi t0, t0, 1
        bne t0, t1, count
        j read

done:   mv a0, s2
        li a7, 1                # PrintInt
        ecall
        la a0, lines
        li a7, 4
        ecall
        mv a0, s3
        li a7, 1
        ecall
        la a0, chars
        li a7, 4
        ecall
        li a7, 10               # Exit
        ecall
