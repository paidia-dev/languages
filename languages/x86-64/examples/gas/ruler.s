# The marks of a ruler: between two long ones stands a shorter one.
# A function that calls itself draws them. Watch its stack in Diagram.
        .globl  _start
        .text
_start: movl    $4, %ebx            # how long the longest is: change it
        call    marks
        movl    $60, %eax           # exit
        xorl    %edi, %edi
        syscall

# Draws the marks up to the length ebx: shorter ones on both sides
marks:  testl   %ebx, %ebx
        jz      1f
        pushq   %rbx                # keep the length over the calls
        decl    %ebx
        call    marks
        movq    (%rsp), %rbx
        call    draw
        decl    %ebx
        call    marks
        popq    %rbx
1:      ret

# Draws one mark: the last ebx signs of the line
draw:   movl    $1, %eax            # write
        movl    $1, %edi
        leal    1(%rbx,%rbx,2), %edx    # a sign is three bytes
        leaq    end(%rip), %rsi
        subq    %rdx, %rsi
        syscall
        ret

        .section .rodata
        .rept   8
        .ascii  "━"
        .endr
        .ascii  "\n"
end:
