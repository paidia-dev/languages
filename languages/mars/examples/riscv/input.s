# Which letter comes most often? Breaking a cipher begins with this:
# in English it is mostly the e. Memory shows how often each one came.
        .eqv SIZE, 64
        .data
counts: .space 104              # a word for each letter
buffer: .space SIZE

        .text
        la s0, counts
read:   li a0, 0                # from the input
        la a1, buffer
        li a2, SIZE
        li a7, 63               # Read
        ecall
        beqz a0, search         # the input has ended
        la t0, buffer
        add t1, t0, a0
count:  lbu t2, 0(t0)
        addi t2, t2, -97        # 0 for an a, 25 for a z
        li t3, 26
        bgeu t2, t3, other      # no letter from a to z
        slli t2, t2, 2
        add t2, t2, s0
        lw t3, 0(t2)
        addi t3, t3, 1
        sw t3, 0(t2)
other:  addi t0, t0, 1
        bne t0, t1, count
        j read

search: li t0, 0                # the letter
        li t1, -1               # how often the best one came
each:   slli t2, t0, 2
        add t2, t2, s0
        lw t3, 0(t2)
        ble t3, t1, less
        mv t1, t3
        mv t4, t0
less:   addi t0, t0, 1
        li t2, 26
        blt t0, t2, each

        addi a0, t4, 97         # back to a letter
        li a7, 11               # PrintChar
        ecall
        li a0, ' '
        ecall
        mv a0, t1
        li a7, 1                # PrintInt
        ecall
        li a7, 10               # Exit
        ecall
