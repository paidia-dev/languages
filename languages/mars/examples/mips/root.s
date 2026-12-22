# The square root of 2 by Newton's method, in double precision: a double is in two registers.
        .data
number: .double 2.0
half:   .double 0.5

        .text
        .globl main
main:   l.d $f0, number
        l.d $f2, half
        mov.d $f12, $f0         # the first guess
        li $s0, 5               # rounds
again:  div.d $f4, $f0, $f12
        add.d $f4, $f4, $f12
        mul.d $f12, $f4, $f2    # the mean of x and 2 / x
        li $v0, 3               # PrintDouble
        syscall
        li $a0, '\n'
        li $v0, 11              # PrintChar
        syscall
        addiu $s0, $s0, -1
        bnez $s0, again
        li $v0, 10              # Exit
        syscall
