; A quotient that does not fit stops the program.
        global  _start
        section .text
_start: mov     rax, 100
        mov     ebx, 7
        mov     edx, 9              ; the upper half of the dividend: `xor edx, edx` was meant
        div     rbx
        mov     edi, eax
        mov     eax, 60
        syscall
