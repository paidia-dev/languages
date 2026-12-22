// Reads lines by calls of Linux, and prints them in capitals until the input ends.
        .text
        .global _start
_start: mov     x0, #1              // to standard output
        adr     x1, prompt
        mov     x2, #length
        mov     x8, #64             // call 64 is write
        svc     #0

read:   mov     x0, #0              // from standard input
        adr     x1, line            // into these bytes
        mov     x2, #256            // so many at most
        mov     x8, #63             // call 63 is read
        svc     #0                  // x0 is the number of bytes it read
        cmp     x0, #0
        b.le    end                 // 0 is the end of the input, less an error

        mov     x2, x0
        mov     x3, #0
next:   ldrb    w4, [x1, x3]
        sub     w5, w4, #'a'
        cmp     w5, #'z' - 'a'
        b.hi    keep                // no letter from a to z
        sub     w4, w4, #'a' - 'A'
        strb    w4, [x1, x3]
keep:   add     x3, x3, #1
        cmp     x3, x2
        b.lo    next

        mov     x0, #1
        mov     x8, #64
        svc     #0
        b       read

end:    mov     x0, #0              // the status: no error
        mov     x8, #93             // call 93 is exit
        svc     #0

        .data
prompt: .ascii "Type some lines, then end the input.\n"
length = . - prompt

        .bss
line:   .space 256
