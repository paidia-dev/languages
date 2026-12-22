# What gcc -O1 makes of this C, with Intel's order: to, from.
#
#     int collatz(long n) {
#       int steps = 0;
#       for (; n != 1; steps++) n = n % 2 ? 3 * n + 1 : n / 2;
#       return steps;
#     }
#     int main(void) { return collatz(27) != 111; }
        .intel_syntax noprefix
        .text
        .globl  collatz
        .type   collatz, @function
collatz:
        mov     ecx, 0
        cmp     rdi, 1
        jne     .L4
.L1:
        mov     eax, ecx
        ret
.L3:
        mov     rax, rdi
        shr     rax, 63
        add     rdi, rax
        sar     rdi
.L5:
        add     ecx, 1
        cmp     rdi, 1
        je      .L1
.L4:
        test    dil, 1
        je      .L3
        lea     rdi, [rdi+1+rdi*2]
        jmp     .L5
        .size   collatz, .-collatz
        .globl  main
        .type   main, @function
main:
        mov     edi, 27
        call    collatz
        cmp     eax, 111
        setne   al
        movzx   eax, al
        ret
        .size   main, .-main
