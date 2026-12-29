# A video has been seen 2 147 483 647 times, and now once more. `addu`
# makes that less than nothing. `add` notices that it does not fit.
        .text
        .globl main
main:   li $t0, 2147483647
        addu $a0, $t0, 1
        li $v0, 1               # PrintInt
        syscall
        add $a0, $t0, 1
        syscall
        li $v0, 10              # Exit
        syscall
