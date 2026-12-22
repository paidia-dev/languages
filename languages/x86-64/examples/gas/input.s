# Reads lines and prints them in capitals until the input ends.
        .globl  _start
        .text
_start: xorl    %r12d, %r12d        # the bytes so far
read:   xorl    %eax, %eax          # call 0 is read
        xorl    %edi, %edi          # from standard input
        leaq    line(%rip), %rsi
        movl    $256, %edx
        syscall
        testq   %rax, %rax
        jle     end                 # 0 is the end of the input, less an error
        addq    %rax, %r12

        movq    %rax, %rdx          # how many came
        xorl    %ecx, %ecx
1:      movb    (%rsi,%rcx), %al
        leal    -'a'(%rax), %edi
        cmpb    $'z' - 'a', %dil
        ja      2f                  # no letter from a to z
        subb    $'a' - 'A', (%rsi,%rcx)
2:      incq    %rcx
        cmpq    %rdx, %rcx
        jb      1b

        movl    $1, %eax            # call 1 is write
        movl    $1, %edi
        syscall
        jmp     read

end:    testq   %r12, %r12
        jnz     3f
        movl    $1, %eax
        movl    $1, %edi
        leaq    none(%rip), %rsi
        movl    $length, %edx
        syscall
3:      movl    $60, %eax
        xorl    %edi, %edi
        syscall

        .section .rodata
none:   .ascii  "Nothing came in.\n"
        .set    length, . - none

        .bss
line:   .skip   256
