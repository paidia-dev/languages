# A cheap thermometer jumps about, and once it said 60. The middle one
# of each three neighbours is calmer. Compare raw and calm in Diagram.
        .eqv COUNT, 8
        .data
raw:    .word 20, 23, 17, 21, 60, 22, 24, 20
calm:   .space 32

        .macro smaller_first (%a, %b)
        slt $t3, %b, %a         # 1 if they have to change places
        move $t4, %a
        movn %a, %b, $t3        # moves if $t3 is not 0
        movn %b, $t4, $t3
        .end_macro

        .text
        .globl main
main:   la $s0, raw
        la $s1, calm
        li $s2, COUNT
        addiu $s2, $s2, -2      # the two ends have no neighbour
next:   lw $t0, 0($s0)
        lw $t1, 4($s0)
        lw $t2, 8($s0)
        smaller_first ($t0, $t1)
        smaller_first ($t1, $t2)
        smaller_first ($t0, $t1)
        sw $t1, 4($s1)          # the middle one

        move $a0, $t1
        li $v0, 1               # PrintInt
        syscall
        li $a0, ' '
        li $v0, 11              # PrintChar
        syscall
        addiu $s0, $s0, 4
        addiu $s1, $s1, 4
        addiu $s2, $s2, -1
        bnez $s2, next

        li $v0, 10              # Exit
        syscall
