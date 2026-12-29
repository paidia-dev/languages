# From station to station: each knows where the next one is. The last
# knows 0, and nobody asks whether the way ends there.
        .data
first:  .word 12, second        # kilometres, and the next
second: .word 8, third
third:  .word 15, 0

        .text
        li s0, 0                # the kilometres so far
        la t0, first
next:   lw t1, 0(t0)
        add s0, s0, t1
        lw t0, 4(t0)
        j next                  # `bnez t0, next` was meant
