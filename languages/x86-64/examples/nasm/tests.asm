; A camera at the road: how many cars were faster than 50?
        default rel
        global  _start

        section .text
_start: lea     rsi, [speeds]
        mov     ecx, 6              ; how many are left
        xor     ebx, ebx
.next:  cmp     dword [rsi], 50
        setg    al                  ; 1 if it was faster, or 0
        movzx   eax, al
        add     ebx, eax
        add     rsi, 4
        dec     ecx
        jnz     .next

        mov     [fast], ebx
        lea     eax, [rbx + '0']
        mov     [digit], al
        mov     eax, 1
        mov     edi, 1
        lea     rsi, [digit]
        mov     edx, 2
        syscall
        mov     eax, 60
        xor     edi, edi
        syscall

        section .data
speeds: dd      48, 63, 50, 51, 39, 72
fast:   dd      0
digit:  db      0, 10
