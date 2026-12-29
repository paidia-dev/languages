; What would a scale say on each planet? One instruction works
; it out for all eight: see ymm0 in Diagram.
        default rel
        global  _start

        section .data align=32
gravity: dd     0.378, 0.907, 1.0, 0.377, 2.36, 0.916, 0.889, 1.12
you:    dd      70.0                    ; your mass: change it
names:  db      "Mercury Venus   Earth   Mars    "
        db      "Jupiter Saturn  Uranus  Neptune "
row:    db      "            kg", 10

        section .bss align=32
scale:  resd    8

        section .text
_start: vbroadcastss ymm0, [you]        ; eight times you
        vmulps  ymm0, ymm0, [gravity]   ; eight products
        vcvtps2dq ymm0, ymm0            ; as whole numbers
        vmovdqa [scale], ymm0

        lea     rbx, [scale]
        lea     rbp, [names]
next:   mov     rax, [rbp]              ; a name has eight letters
        mov     [row], rax
        mov     dword [row + 8], "    "
        mov     eax, [rbx]
        lea     rsi, [row + 11]
        mov     ecx, 10
digit:  xor     edx, edx                ; the last digit first
        div     ecx
        add     dl, '0'
        dec     rsi
        mov     [rsi], dl
        test    eax, eax
        jnz     digit

        mov     eax, 1                  ; write the row
        mov     edi, 1
        lea     rsi, [row]
        mov     edx, 15
        syscall
        add     rbx, 4
        add     rbp, 8
        cmp     rbx, scale + 32
        jb      next

        mov     eax, 60                 ; exit
        xor     edi, edi
        syscall
