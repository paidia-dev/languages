# Fifteen numbers in order: four looks find any of them. Open
# Diagram: t0 and t1 close in on it, and t2 is where we look.
        .data
table:  .word 3, 8, 12, 19, 24, 31, 38, 45, 52, 59, 67, 71, 80, 88, 95
yes:    .asciz "Found."
no:     .asciz "It is not there."

        .text
        .globl main
main:   li s0, 67               # what we look for: change it
        la t0, table
        addi t1, t0, 56         # the last of the fifteen

look:   sub t2, t1, t0
        srli t2, t2, 3
        slli t2, t2, 2
        add t2, t0, t2          # the middle of t0 and t1
        lw t3, (t2)
        mv a0, t3
        li a7, 1                # PrintInt
        ecall
        li a0, ' '
        li a7, 11               # PrintChar
        ecall

        la a0, yes
        beq t3, s0, end
        blt t3, s0, right
        addi t1, t2, -4         # it is to the left
        j next
right:  addi t0, t2, 4          # it is to the right
next:   bleu t0, t1, look

        la a0, no
end:    li a7, 4                # PrintString
        ecall
        li a7, 10               # Exit
        ecall
