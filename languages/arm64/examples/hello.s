// Prints a string, one character at a time.
        .text
        adr     x1, message
next:   ldrb    w0, [x1], #1        // load a byte, then step to the next
        cbz     w0, done            // the string ends with a 0
        msr     console, x0         // print it
        b       next
done:   hlt     #0

        .data
message: .asciz "Hello, world!\n"
