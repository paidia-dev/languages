# How often does a church clock strike in a day? Once at one o'clock,
# twice at two, up to twelve, and all of it twice.
        .data
strikes: .word 0

        .text
        .globl main
main:   li $t0, 12              # the hour
        li $s0, 0
hour:   addu $s0, $s0, $t0
        addiu $t0, $t0, -1
        bnez $t0, hour
        sll $s0, $s0, 1         # the day has two halves

        sw $s0, strikes
        move $a0, $s0
        li $v0, 1               # PrintInt
        syscall
        li $v0, 10              # Exit
        syscall
