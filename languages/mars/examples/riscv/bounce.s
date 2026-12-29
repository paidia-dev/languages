# A ball falls from 200 centimetres, and comes up to 0.7 of that. How
# high does it come each time, until it stays under ten?
        .data
height: .double 200.0
part:   .double 0.7
end:    .double 10.0

        .text
        fld fs0, height, t0
        fld fs1, part, t0
        fld fs2, end, t0
again:  fcvt.w.d a0, fs0        # to the nearest whole number
        li a7, 1                # PrintInt
        ecall
        li a0, '\n'
        li a7, 11               # PrintChar
        ecall
        fmul.d fs0, fs0, fs1    # the next height
        fgt.d t0, fs0, fs2
        bnez t0, again

        li a7, 10               # Exit
        ecall
