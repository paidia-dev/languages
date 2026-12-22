; Factorials, by a function that calls itself.
        default rel
        global  _start

        section .text
_start: mov     ebx, 1
.next:  mov     edi, ebx
        call    factorial
        mov     rdi, rax
        call    print
        inc     ebx
        cmp     ebx, 20             ; 21! has more than 64 bits
        jbe     .next

        mov     eax, 60
        xor     edi, edi
        syscall

; rax = rdi!
factorial:
        mov     eax, 1
        cmp     rdi, 1
        jbe     .done
        push    rdi                 ; keep it over the call
        dec     rdi
        call    factorial
        pop     rdi
        imul    rax, rdi
.done:  ret

; Prints rdi as a decimal number, and a new line.
print:  lea     rsi, [end - 1]
        mov     byte [rsi], 10
        mov     rax, rdi
        mov     ecx, 10
.digit: xor     edx, edx
        div     rcx                 ; rax = rax / 10, rdx = the rest
        add     dl, '0'
        dec     rsi
        mov     [rsi], dl
        test    rax, rax
        jnz     .digit

        lea     rdx, [end]
        sub     rdx, rsi            ; the length
        mov     edi, 1
        mov     eax, 1
        syscall
        ret

        section .bss
        resb    32
end:
