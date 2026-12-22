; Greets the name in the first line of the input, or its first argument.
        default rel
        global  _start

        section .text
_start: mov     r12, [rsp + 16]     ; the first argument, or 0
        mov     r13d, 0             ; its length
        test    r12, r12
        jz      .read
.count: cmp     byte [r12 + r13], 0
        je      .greet
        inc     r13
        jmp     .count

.read:  xor     eax, eax            ; call 0 is read
        xor     edi, edi            ; from standard input
        lea     rsi, [line]
        mov     edx, 256
        syscall
        lea     r12, [line]
        lea     r13, [rax - 1]      ; without the new line
        cmp     rax, 1
        jg      .greet
        lea     r12, [world]        ; nothing came
        mov     r13d, 5

.greet: lea     rsi, [hello]
        mov     edx, 7
        call    write
        mov     rsi, r12
        mov     rdx, r13
        call    write
        lea     rsi, [mark]
        mov     edx, 2
        call    write
        mov     eax, 60
        xor     edi, edi
        syscall

; Writes rdx bytes from rsi.
write:  mov     eax, 1
        mov     edi, 1
        syscall
        ret

        section .rodata
hello:  db      "Hello, "
world:  db      "world"
mark:   db      "!", 10

        section .bss
line:   resb    256
