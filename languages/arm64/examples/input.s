// Reads a name and greets it.
        .text
        adr     x1, question
        bl      print
        adr     x3, name
        mov     x4, x3
        add     x5, x3, #255        // the last byte stays 0
read:   mrs     x0, console         // the next key, 0 when there is none
        cbz     x0, end
        cmp     x0, #'\n'
        b.eq    end
        cmp     x4, x5
        b.eq    read                // no room for more
        strb    w0, [x4], #1
        b       read
end:    cmp     x4, x3
        b.eq    nobody
        adr     x1, hello
        bl      print
        adr     x1, name
        bl      print
        b       last
nobody: adr     x1, stranger
        bl      print
last:   adr     x1, mark
        bl      print
        hlt     #0

// Prints the string at x1.
print:  ldrb    w0, [x1], #1
        cbz     w0, printed
        msr     console, x0
        b       print
printed: ret

        .data
question: .asciz "What is your name?\n"
hello:    .asciz "Hello, "
stranger: .asciz "Hello, stranger"
mark:     .asciz "!\n"

        .bss
name:   .space 256
