# System calls print and end a program: the number of the call is in a7.
        .data
hello:  .asciz "Hello, world!\n"

        .text
        la a0, hello
        li a7, 4                # PrintString
        ecall

        li a7, 10               # Exit
        ecall
