# With delay slots, as in a processor: the instruction after a branch runs before it is taken.
        .set noreorder
        .text
        .globl main
main:   li $t0, 5
        li $a0, 0
loop:   addiu $t0, $t0, -1
        bnez $t0, loop
        addiu $a0, $a0, 1       # in the slot, so it runs each time, the last one too

        li $v0, 1               # PrintInt
        syscall
        li $v0, 10              # Exit
        syscall
