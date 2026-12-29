# A number in binary. Its digits come out in the wrong order, so
# the stack turns them round. Open Diagram, and press Next.
        .data
text:   .asciiz " in binary: "

        .text
        .globl main
main:   li $s0, 13              # change it
        move $a0, $s0
        li $v0, 1               # PrintInt
        syscall
        la $a0, text
        li $v0, 4               # PrintString
        syscall

        li $t0, 0               # how many digits
push:   andi $t1, $s0, 1        # the last digit
        srl $s0, $s0, 1         # and what is left without it
        addiu $sp, $sp, -4
        sw $t1, 0($sp)
        addiu $t0, $t0, 1
        bnez $s0, push

pop:    lw $a0, 0($sp)
        addiu $sp, $sp, 4
        li $v0, 1
        syscall
        addiu $t0, $t0, -1
        bnez $t0, pop

        li $v0, 10              # Exit
        syscall
