; How many weeks are 100 days? `div` takes the number from two
; registers, and somebody forgot to clear the upper one.
        global  _start
        section .text
_start: mov     edx, 9              ; `xor edx, edx` was meant
        mov     eax, 100
        mov     ebx, 7
        div     rbx                 ; rax = weeks, rdx = days left
        mov     edi, eax
        mov     eax, 60
        syscall
