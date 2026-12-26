# The sum of a table of numbers.
        .data
table:  .word 3, 1, 4, 1
total:  .word 0

        .text
        .globl main
main:   la $s0, table
        li $s1, 4               # how many are left
        li $s2, 0
next:   lw $t0, 0($s0)
        addu $s2, $s2, $t0
        addiu $s0, $s0, 4
        addiu $s1, $s1, -1
        bnez $s1, next

        sw $s2, total
        move $a0, $s2
        li $v0, 1               # PrintInt
        syscall
        li $v0, 10              # Exit
        syscall
