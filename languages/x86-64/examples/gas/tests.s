# The sum of a table of numbers. The sum prints as one digit.
        .globl  _start
        .text
_start: leaq    table(%rip), %rsi
        movl    $4, %ecx            # how many are left
        xorl    %ebx, %ebx
next:   addl    (%rsi), %ebx
        addq    $4, %rsi
        decl    %ecx
        jnz     next

        movl    %ebx, total(%rip)
        leal    '0'(%rbx), %eax
        movb    %al, digit(%rip)
        movl    $1, %eax
        movl    $1, %edi
        leaq    digit(%rip), %rsi
        movl    $2, %edx
        syscall
        movl    $60, %eax
        xorl    %edi, %edi
        syscall

        .data
table:  .long   3, 1, 4, 1
total:  .long   0
digit:  .byte   0, 10
