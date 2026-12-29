# When can you drink the coffee? Each minute it loses a tenth of what
# it is warmer than the room. A double stands in two registers.
        .data
coffee: .double 90.0
room:   .double 20.0
warm:   .double 55.0            # so you like it
part:   .double 0.1
text:   .asciiz "degrees\nMinutes: "

        .text
        .globl main
main:   l.d $f0, coffee
        l.d $f2, room
        l.d $f4, warm
        l.d $f6, part
        li $s0, 0               # minutes
wait:   sub.d $f8, $f0, $f2
        mul.d $f8, $f8, $f6
        sub.d $f0, $f0, $f8     # a minute later
        addiu $s0, $s0, 1
        cvt.w.d $f12, $f0       # to a whole number of degrees
        mfc1 $a0, $f12
        li $v0, 1               # PrintInt
        syscall
        li $a0, ' '
        li $v0, 11              # PrintChar
        syscall
        c.lt.d $f4, $f0
        bc1t wait

        la $a0, text
        li $v0, 4               # PrintString
        syscall
        move $a0, $s0
        li $v0, 1
        syscall
        li $v0, 10              # Exit
        syscall
