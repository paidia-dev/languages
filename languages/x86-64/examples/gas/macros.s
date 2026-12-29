# How deep is the well? Count the seconds until the stone is down.
# The assembler works the rows out: the program prints a ready text.
        .macro  row seconds
        .set    metres, (49 * \seconds * \seconds + 5) / 10 # 4.9 t²
        .ascii  "\seconds s "
        .rept   metres / 5
        .ascii  "█"
        .endr
        .byte   ' '
        .if     metres >= 100
        .byte   '0' + metres / 100
        .endif
        .if     metres >= 10
        .byte   '0' + metres / 10 % 10
        .endif
        .byte   '0' + metres % 10
        .ascii  " m\n"
        .endm

        .globl  _start
        .text
_start: movl    $1, %eax            # write
        movl    $1, %edi
        leaq    text(%rip), %rsi
        movl    $length, %edx
        syscall
        movl    $60, %eax           # exit
        xorl    %edi, %edi
        syscall

        .section .rodata
text:   .irp    seconds, 1, 2, 3, 4, 5
        row     \seconds
        .endr
        .set    length, . - text
