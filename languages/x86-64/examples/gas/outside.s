# A read outside of the program's memory stops it.
        .globl  _start
        .text
_start: leaq    numbers(%rip), %rsi
        movl    $1000000, %ecx      # there are only three
        movq    (%rsi,%rcx,8), %rax
        movl    $60, %eax
        xorl    %edi, %edi
        syscall

        .data
numbers:
        .quad   1, 2, 3
