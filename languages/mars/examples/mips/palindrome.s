# Does a word read the same from both ends? If its first and its last
# letter are alike, a call asks the same of the word between them.
        .data
word:   .asciiz "rotator"
yes:    .asciiz " reads the same from both ends"
no:     .asciiz " is another word from its end"

        .text
        .globl main
main:   la $a0, word
        li $v0, 4               # PrintString
        syscall

        la $a0, word
        addiu $a1, $a0, 6       # its last letter
        jal same
        la $a0, yes
        bnez $v0, print
        la $a0, no
print:  li $v0, 4
        syscall
        li $v0, 10              # Exit
        syscall

# $v0 = 1 if the letters from $a0 to $a1 are the same from both ends
same:   li $v0, 1
        bgeu $a0, $a1, end      # one letter, or none
        lbu $t0, 0($a0)
        lbu $t1, 0($a1)
        li $v0, 0
        bne $t0, $t1, end
        addiu $sp, $sp, -4
        sw $ra, 0($sp)          # the way back
        addiu $a0, $a0, 1
        addiu $a1, $a1, -1
        jal same
        lw $ra, 0($sp)
        addiu $sp, $sp, 4
end:    jr $ra
