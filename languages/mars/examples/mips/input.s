# Counts the lines and the characters of the input, and prints the program's arguments.
        .eqv SIZE, 64
        .data
buffer: .space SIZE
lines:  .asciiz " lines, "
chars:  .asciiz " characters\n"

        .text
        .globl main
main:   move $s0, $a0           # how many arguments there are
        move $s1, $a1           # the addresses of their texts
arguments:
        beqz $s0, input
        lw $a0, 0($s1)
        li $v0, 4               # PrintString
        syscall
        li $a0, '\n'
        li $v0, 11              # PrintChar
        syscall
        addiu $s1, $s1, 4
        addiu $s0, $s0, -1
        b arguments

input:  li $s2, 0               # lines
        li $s3, 0               # characters
read:   li $a0, 0               # from the input
        la $a1, buffer
        li $a2, SIZE
        li $v0, 14              # Read
        syscall
        beqz $v0, done          # the input has ended
        addu $s3, $s3, $v0
        la $t0, buffer
        addu $t1, $t0, $v0
count:  lbu $t2, 0($t0)
        seq $t2, $t2, 10        # 1 for the end of a line
        addu $s2, $s2, $t2
        addiu $t0, $t0, 1
        bne $t0, $t1, count
        b read

done:   move $a0, $s2
        li $v0, 1               # PrintInt
        syscall
        la $a0, lines
        li $v0, 4
        syscall
        move $a0, $s3
        li $v0, 1
        syscall
        la $a0, chars
        li $v0, 4
        syscall
        li $v0, 10              # Exit
        syscall
