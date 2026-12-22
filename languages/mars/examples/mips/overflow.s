# `add` checks that the sum fits in 32 bits, `addu` does not.
        .text
        .globl main
main:   li $t0, 0x7fffffff
        addu $t1, $t0, 1
        add $t2, $t0, 1
        li $v0, 10
        syscall
