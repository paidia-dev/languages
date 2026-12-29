# How many metres does light travel in a year? A register of 32 bits
# ends at 4 294 967 295. This program has 64.
        .attribute arch, "rv64gc"
        .data
metres: .dword 0

        .text
        li s0, 299792458        # metres in a second
        li s1, 31557600         # seconds in a year of 365.25 days
        mul s0, s0, s1

        la t0, metres
        sd s0, 0(t0)
        mv a0, s0
        li a7, 1                # PrintInt
        ecall
        li a7, 10               # Exit
        ecall
