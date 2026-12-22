# Sorts numbers where they stand, by insertion. The tab Memory shows them afterwards.
        .eqv COUNT, 8
        .data
numbers:
        .word 31, -4, 15, 9, 2, -6, 5, 35

        .macro print_char (%c)
        li a0, %c
        li a7, 11               # PrintChar
        ecall
        .end_macro

        .text
        la s0, numbers
        li s1, COUNT
        li t0, 1                # the numbers before this one are in order
next:   slli t1, t0, 2
        add t1, t1, s0
        lw t2, 0(t1)            # the number to insert
back:   ble t1, s0, place
        lw t3, -4(t1)
        ble t3, t2, place
        sw t3, 0(t1)
        addi t1, t1, -4
        j back
place:  sw t2, 0(t1)
        addi t0, t0, 1
        blt t0, s1, next

        li t0, 0
print:  slli t1, t0, 2
        add t1, t1, s0
        lw a0, 0(t1)
        li a7, 1                # PrintInt
        ecall
        print_char (' ')
        addi t0, t0, 1
        blt t0, s1, print
        print_char ('\n')

        li a7, 10               # Exit
        ecall
