; What does a program get when you type a letter? One byte, as a
; number. And for an é, or an emoji? Type a line.
        default rel
        global  _start

        section .text
_start: xor     eax, eax            ; call 0 is read
        xor     edi, edi            ; from standard input
        lea     rsi, [line]
        mov     edx, 64
        syscall

        lea     r8, [digits]
        lea     rdi, [text]         ; where the next digit goes
        lea     rdx, [rsi + rax]    ; the end of the line
        jmp     .test
.next:  movzx   eax, byte [rsi]
        inc     rsi
        mov     ebx, eax
        shr     eax, 4              ; four bits are a digit from 0 to F
        and     ebx, 15
        mov     al, [r8 + rax]
        mov     bl, [r8 + rbx]
        mov     [rdi], al
        mov     [rdi + 1], bl
        mov     byte [rdi + 2], ' '
        add     rdi, 3
.test:  cmp     rsi, rdx
        jb      .next

        lea     rsi, [text]
        mov     rdx, rdi
        sub     rdx, rsi            ; the length
        mov     eax, 1              ; call 1 is write
        mov     edi, 1
        syscall
        mov     eax, 60             ; call 60 is exit
        xor     edi, edi
        syscall

        section .rodata
digits: db      "0123456789ABCDEF"

        section .bss
line:   resb    64
text:   resb    3 * 64
