# One instruction turns a word around: eight letters fill rax,
# and bswap reverses its bytes. Try "redrawer".
        .globl  main
        .data
word:   .ascii  "stressed\n"

        .text
main:   movq    word(%rip), %rax
        bswapq  %rax
        movq    %rax, word(%rip)

        movl    $1, %eax                # write
        movl    $1, %edi                # to the output
        leaq    word(%rip), %rsi
        movl    $9, %edx                # nine bytes
        syscall
        xorl    %eax, %eax
        ret
