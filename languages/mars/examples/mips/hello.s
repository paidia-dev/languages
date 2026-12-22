# System calls print and end a program: the number of the call is in $v0.
        .data
hello:  .asciiz "Hello, world!\n"

        .text
        .globl main
main:   la $a0, hello
        li $v0, 4               # PrintString
        syscall

        li $v0, 10              # Exit
        syscall
