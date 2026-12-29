# The sum of a table, by a function that calls itself. Each call has a part of
# the stack of its own: look at the diagram.
        .globl  _start
        .text
_start: leaq    table(%rip), %rdi
        movl    $3, %esi            # so many numbers
        call    sum

        addl    $'0', %eax          # the sum has one digit
        movb    %al, digit(%rip)
        movl    $1, %eax
        movl    $1, %edi
        leaq    digit(%rip), %rsi
        movl    $2, %edx
        syscall
        movl    $60, %eax
        xorl    %edi, %edi
        syscall

# eax = the sum of the esi numbers from rdi on, of which there is one at least
sum:    pushq   %rbp
        movq    %rsp, %rbp
        subq    $16, %rsp
        movl    (%rdi), %eax
        decl    %esi
        jz      done                # it is the last one
        movl    %eax, -4(%rbp)      # keep it over the call
        addq    $4, %rdi
        call    sum                 # the sum of the others
        addl    -4(%rbp), %eax
done:   leave
        ret

        .data
digit:  .byte   0, 10
        .balign 4
table:  .long   3, 1, 4
