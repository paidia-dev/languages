# Prints a line by a system call of Linux. AT&T's order: from, to.
        .globl  _start
        .text
_start: movl    $1, %eax            # call 1 is write
        movl    $1, %edi            # to standard output
        leaq    text(%rip), %rsi    # from here
        movl    $length, %edx       # so many bytes
        syscall

        movl    $60, %eax           # call 60 is exit
        xorl    %edi, %edi          # with status 0: no error
        syscall

        .section .rodata
text:   .ascii  "Hello, world!\n"
        .set    length, . - text
