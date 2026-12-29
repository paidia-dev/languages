# How many days does March have? `movq` takes the first number where
# `leaq` takes its address, and 31 is no address a program may read.
        .globl  _start
        .text
_start: movq    days(%rip), %rsi    # `leaq` was meant
        movq    16(%rsi), %rdi      # the third number
        movl    $60, %eax           # its status says it
        syscall

        .data
days:   .quad   31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31
