; Prints a line by a system call of Linux.
        global  _start

        section .text
_start: mov     eax, 1              ; call 1 is write
        mov     edi, 1              ; to standard output
        lea     rsi, [rel text]     ; from here
        mov     edx, length         ; so many bytes
        syscall

        mov     eax, 60             ; call 60 is exit
        xor     edi, edi            ; with status 0: no error
        syscall

        section .rodata
text:   db      "Hello, world!", 10
length  equ     $ - text
