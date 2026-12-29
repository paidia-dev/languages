# A photo lies on its side. Each of its columns, read from below,
# becomes a row, and it stands.
        .eqv WIDTH, 7
        .eqv HEIGHT, 5
        .data
photo:  .ascii " @@   @"
        .ascii "@  @ @ "
        .ascii "@  @@  "
        .ascii "@  @   "
last:   .ascii "@@@@@@@"

        .macro print (%register)
        mv a0, %register
        li a7, 11               # PrintChar
        ecall
        .end_macro

        .text
        li s0, 0                # the column
row:    la s1, last
        add s1, s1, s0
        li s2, HEIGHT
pixel:  lbu t0, 0(s1)
        print (t0)
        print (t0)              # twice, since a letter is narrow
        addi s1, s1, -WIDTH     # the pixel above
        addi s2, s2, -1
        bnez s2, pixel

        li t0, '\n'
        print (t0)
        addi s0, s0, 1
        li t1, WIDTH
        blt s0, t1, row

        li a7, 10               # Exit
        ecall
