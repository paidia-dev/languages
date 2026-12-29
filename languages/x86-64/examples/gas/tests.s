# A parity bit makes the number of ones in a byte even. Then one bit
# that turns over on the way is noticed.
        .globl  _start
        .text
_start: movzbl  letter(%rip), %eax
        xorl    %ebx, %ebx          # the parity
        movl    $7, %ecx            # a letter has seven bits
        movl    %eax, %edx
next:   xorl    %edx, %ebx          # its last bit counts
        shrl    %edx
        decl    %ecx
        jnz     next
        andl    $1, %ebx

        movl    %ebx, %edx
        shll    $7, %edx
        orl     %edx, %eax          # the eighth bit is the parity
        movb    %al, sent(%rip)
        addb    $'0', %bl
        movb    %bl, digit(%rip)
        movl    $1, %eax
        movl    $1, %edi
        leaq    digit(%rip), %rsi
        movl    $2, %edx
        syscall
        movl    $60, %eax
        xorl    %edi, %edi
        syscall

        .data
letter: .byte   'C'                 # 1000011 has three ones
sent:   .byte   0
digit:  .byte   0, 10
