; In how many ways can you climb six steps, one or two at a time?
; A function that asks itself: watch its stack in Diagram.
        default rel
        global  _start

        section .text
_start: mov     edi, 6              ; the steps: change it, up to 10
        call    ways

        mov     ecx, 10             ; the number as two digits
        xor     edx, edx
        div     ecx
        add     al, '0'
        add     dl, '0'
        mov     [text], al
        mov     [text + 1], dl
        mov     eax, 1              ; write
        mov     edi, 1
        lea     rsi, [text]
        mov     edx, length
        syscall
        mov     eax, 60             ; exit
        xor     edi, edi
        syscall

; eax = the ways up edi steps: those that begin with a single
; step, and those that begin with two at once
ways:   mov     eax, 1
        cmp     edi, 1
        jbe     .done               ; one way up one step, or none
        push    rdi                 ; keep it over the call
        dec     edi
        call    ways
        pop     rdi
        push    rax                 ; keep the first answer
        sub     edi, 2
        call    ways
        pop     rcx
        add     eax, ecx
.done:  ret

        section .data
text:   db      "00 ways", 10
length  equ     $ - text
