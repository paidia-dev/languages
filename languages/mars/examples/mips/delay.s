# With delay slots, as in a processor: the instruction behind a branch
# runs before the jump. So this counts down in the slot, to 0.
        .set noreorder
        .text
        .globl main
main:   li $a0, 3
        li $v0, 1               # PrintInt
loop:   syscall
        bgtz $a0, loop
        addiu $a0, $a0, -1      # in the slot, so it runs each time
        li $v0, 10              # Exit
        syscall
