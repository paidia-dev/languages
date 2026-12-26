; The sum of a table of numbers. The sum prints as one digit.
        default rel
        global  _start

        section .text
_start: lea     rsi, [table]
        mov     ecx, 4              ; how many are left
        xor     ebx, ebx
.next:  add     ebx, [rsi]
        add     rsi, 4
        dec     ecx
        jnz     .next

        mov     [total], ebx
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
table:  dd      3, 1, 4, 1
total:  dd      0
digit:  db      0, 10
