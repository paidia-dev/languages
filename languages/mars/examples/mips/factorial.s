# A recursive function: it keeps what it needs after a call on the stack.
        .text
        .globl main
factorial:                      # $a0! in $v0
        li $v0, 1
        blt $a0, 2, done
        addiu $sp, $sp, -8
        sw $ra, 4($sp)
        sw $a0, 0($sp)
        addiu $a0, $a0, -1
        jal factorial
        lw $a0, 0($sp)
        mul $v0, $v0, $a0
        lw $ra, 4($sp)
        addiu $sp, $sp, 8
done:   jr $ra

main:   li $a0, 10
        jal factorial
        move $a0, $v0
        li $v0, 1               # PrintInt
        syscall
        li $v0, 10              # Exit
        syscall
