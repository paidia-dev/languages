# Macros, a table made by the assembler, and floating point.
        .macro  print text
        movl    $1, %eax
        movl    $1, %edi
        leaq    \text(%rip), %rsi
        movl    $\text\()_length, %edx
        syscall
        .endm

        .globl  _start
        .text
_start: xorpd   %xmm0, %xmm0        # the sum
        xorl    %ebx, %ebx
1:      leaq    squares(%rip), %rdx
        cvtsi2sdl (%rdx,%rbx,4), %xmm1
        sqrtsd  %xmm1, %xmm1
        addsd   %xmm1, %xmm0
        incl    %ebx
        cmpl    $count, %ebx
        jb      1b

        ucomisd expected(%rip), %xmm0
        jne     2f
        print   right
        jmp     3f
2:      print   wrong
3:      movl    $60, %eax
        xorl    %edi, %edi
        syscall

        .section .rodata
squares:
        .set    i, 1
        .rept   10
        .long   i * i
        .set    i, i + 1
        .endr
        .set    count, (. - squares) / 4
        .balign 8
expected:
        .double 55
right:  .ascii  "1 + 2 + 3 + … + 10 is 55.\n"
        .set    right_length, . - right
wrong:  .ascii  "Wrong\n"
        .set    wrong_length, . - wrong
