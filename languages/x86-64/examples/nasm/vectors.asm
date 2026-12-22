; Eight numbers at a time: the dot product of two arrays, with AVX.
; Run it, then look at the registers.
        default rel
        global  _start
        section .text
_start: vxorps  ymm0, ymm0, ymm0    ; eight sums, all 0
        xor     ecx, ecx
.next:  vmovaps ymm1, [a + rcx]
        vfmadd231ps ymm0, ymm1, [b + rcx]   ; ymm0 = ymm1 * b + ymm0
        add     rcx, 32
        cmp     rcx, size
        jb      .next

        vextractf128 xmm1, ymm0, 1  ; add up the eight sums
        vaddps  xmm0, xmm0, xmm1
        vhaddps xmm0, xmm0, xmm0
        vhaddps xmm0, xmm0, xmm0
        vmovss  [result], xmm0
        vcvttss2si ebx, xmm0        ; as an integer: 204

        mov     eax, 60
        xor     edi, edi
        syscall

        section .rodata align=32
a:      dd      1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0
        times 8 dd 0.5
size    equ     $ - a
        align   32
b:      dd      1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0
        times 8 dd 0.0

        section .bss
result: resd    1
