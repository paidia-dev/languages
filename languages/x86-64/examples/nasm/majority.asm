; A message came three times, each time damaged in another place.
; Two against one, bit by bit, make it whole again.
        default rel
        global  _start

        section .text
_start: mov     rax, [first]        ; eight letters in a register
        mov     rbx, [second]
        mov     rcx, [third]

        mov     rdx, rax
        and     rdx, rbx            ; the bits that the first two share
        or      rax, rbx
        and     rax, rcx            ; those of either that the third has
        or      rax, rdx
        mov     [whole], rax

        mov     eax, 1              ; write
        mov     edi, 1
        lea     rsi, [first]
        mov     edx, length
        syscall
        mov     eax, 60             ; exit
        xor     edi, edi
        syscall

        section .data
first:  db      "LANX NOW", 10
second: db      "L?ND NOW", 10
third:  db      "LAND %OW", 10
whole:  db      "        ", 10
length  equ     $ - first
