// Cn y rd ths? Type lines: they come back without vowels, a third
// shorter. The calls are those of Linux.
        .text
        .global _start
_start: mov     x0, #0              // from standard input
        adr     x1, line            // into these bytes
        mov     x2, #256            // so many at most
        mov     x8, #63             // call 63 is read
        svc     #0                  // x0 is the number of bytes it read
        cmp     x0, #0
        b.le    end                 // 0 is the end of the input, less an error

        add     x2, x1, x0          // the end of what came
        mov     x3, x1              // x3 reads, x4 writes behind it
        mov     x4, x1
        ldr     w5, vowels
next:   ldrb    w6, [x3], #1
        sub     w7, w6, #'a'
        cmp     w7, #25
        b.hi    keep                // no letter from a to z
        lsr     w7, w5, w7          // the bit of this letter
        tbnz    w7, #0, skip
keep:   strb    w6, [x4], #1
skip:   cmp     x3, x2
        b.lo    next

        mov     x0, #1              // to standard output
        sub     x2, x4, x1          // what is left
        mov     x8, #64             // call 64 is write
        svc     #0
        b       _start

end:    mov     x0, #0              // the status: no error
        mov     x8, #93             // call 93 is exit
        svc     #0

        .data
vowels: .word   0b100000100000100010001     // u, o, i, e and a

        .bss
line:   .space  256
