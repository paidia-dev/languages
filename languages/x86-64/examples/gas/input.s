# Type a telegram: it goes in capitals, and a full stop is a word.
# STOP is five bytes with its blank, so the text grows as it goes.
        .globl  _start
        .text
_start: xorl    %eax, %eax          # call 0 is read
        xorl    %edi, %edi          # from standard input
        leaq    line(%rip), %rsi
        movl    $256, %edx
        syscall
        testq   %rax, %rax
        jle     end                 # 0 is the end of the input, less an error

        leaq    (%rsi,%rax), %rcx   # where the line ends
        leaq    telegram(%rip), %rdi
next:   movb    (%rsi), %al
        incq    %rsi
        cmpb    $'.', %al
        jne     letter
        movl    $0x4f545320, (%rdi) # " STO", the last letter first
        addq    $4, %rdi
        movb    $'P', %al
letter: leal    -'a'(%rax), %edx
        cmpb    $'z' - 'a', %dl
        ja      keep                # no letter from a to z
        subb    $'a' - 'A', %al
keep:   movb    %al, (%rdi)
        incq    %rdi
        cmpq    %rcx, %rsi
        jb      next

        leaq    telegram(%rip), %rsi
        movq    %rdi, %rdx
        subq    %rsi, %rdx          # how long it is
        movl    $1, %eax            # call 1 is write
        movl    $1, %edi
        syscall
        jmp     _start

end:    movl    $60, %eax           # call 60 is exit
        xorl    %edi, %edi
        syscall

        .bss
line:   .skip   256
telegram: .skip 5 * 256
