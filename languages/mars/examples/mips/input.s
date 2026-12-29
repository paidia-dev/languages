# How long does a speech take? Type or paste it. Who speaks calmly
# says two words a second.
        .eqv SIZE, 64
        .data
buffer: .space SIZE
words:  .asciiz " words, "
seconds: .asciiz " seconds\n"

        .text
        .globl main
main:   li $s0, 0               # words
        li $s1, 1               # 1 where a word can begin
read:   li $a0, 0               # from the input
        la $a1, buffer
        li $a2, SIZE
        li $v0, 14              # Read
        syscall
        beqz $v0, done          # the input has ended
        la $t0, buffer
        addu $t1, $t0, $v0
next:   lbu $t2, 0($t0)
        sgtu $t2, $t2, ' '      # 1 for a letter, 0 for a blank
        and $t3, $t2, $s1       # 1 for the first of a word
        addu $s0, $s0, $t3
        xori $s1, $t2, 1
        addiu $t0, $t0, 1
        bne $t0, $t1, next
        b read

done:   move $a0, $s0
        li $v0, 1               # PrintInt
        syscall
        la $a0, words
        li $v0, 4               # PrintString
        syscall
        addiu $a0, $s0, 1       # rounded up
        srl $a0, $a0, 1
        li $v0, 1
        syscall
        la $a0, seconds
        li $v0, 4
        syscall
        li $v0, 10              # Exit
        syscall
