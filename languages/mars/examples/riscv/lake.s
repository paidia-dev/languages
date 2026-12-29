# How large is the lake? A function marks the square it stands on, and
# asks its four neighbours. Water is o, and land stops it.
        .eqv WIDTH, 10          # with the end of the line
        .data
map:    .ascii ".........\n"
        .ascii ".oo...oo.\n"
        .ascii ".oooo..o.\n"
        .ascii "...ooo...\n"
        .asciz ".........\n"

        .text
        .globl main
main:   la a0, map
        addi a0, a0, 12         # a place in the water
        call lake

        la a0, map
        li a7, 4                # PrintString
        ecall
        mv a0, s0
        li a7, 1                # PrintInt
        ecall
        li a7, 10               # Exit
        ecall

# Marks all the water that a0 is part of, and counts it in s0.
lake:   lbu t0, 0(a0)
        li t1, 'o'
        bne t0, t1, land
        li t0, '@'              # nobody counts it again
        sb t0, 0(a0)
        addi s0, s0, 1

        addi sp, sp, -16
        sw ra, 12(sp)
        sw a0, 8(sp)
        addi a0, a0, 1          # to the right
        call lake
        lw a0, 8(sp)
        addi a0, a0, -1         # to the left
        call lake
        lw a0, 8(sp)
        addi a0, a0, WIDTH      # down
        call lake
        lw a0, 8(sp)
        addi a0, a0, -WIDTH     # up
        call lake
        lw ra, 12(sp)
        addi sp, sp, 16
land:   ret
