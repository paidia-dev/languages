# Four numbers at a time: what eight things cost, each price times how many, with SSE.
# Run it, then look at the registers, or at the diagram.
        .globl  _start
        .text
_start: leaq    prices(%rip), %rsi
        leaq    counts(%rip), %rdi
        movl    $2, %ecx            # two times four numbers
        xorps   %xmm0, %xmm0        # four sums, all 0
next:   movaps  (%rsi), %xmm1
        mulps   (%rdi), %xmm1
        addps   %xmm1, %xmm0
        addq    $16, %rsi
        addq    $16, %rdi
        decl    %ecx
        jnz     next

        haddps  %xmm0, %xmm0        # add up the four sums
        haddps  %xmm0, %xmm0
        movss   %xmm0, total(%rip)

        movl    $60, %eax
        xorl    %edi, %edi
        syscall

        .section .rodata
        .balign 16
prices: .float  1.5, 2.0, 0.5, 4.0, 1.0, 2.5, 3.0, 0.25
counts: .float  2.0, 3.0, 4.0, 1.0, 5.0, 2.0, 1.0, 8.0

        .bss
        .balign 4
total:  .skip   4
