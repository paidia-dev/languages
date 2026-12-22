// Prints a line as programs on Linux do: by calls of the system.
        .text
        .global _start
_start: mov     x0, #1              // to standard output
        adr     x1, message         // the text
        mov     x2, #length         // its length in bytes
        mov     x8, #64             // call 64 is write
        svc     #0

        mov     x0, #0              // the status: no error
        mov     x8, #93             // call 93 is exit
        svc     #0

        .data
message: .ascii "Hello, world!\n"
length = . - message
