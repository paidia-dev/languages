# A chart from the input: each line is a day and its degrees.
# &rs reads the input, and &args has the arguments of the program.
Lines ← ⊜□⊸≠@\n &rs∞0
Day   ← ⊢⊜□⊸≠@\s
Bar   ← ▽⊙@█⋕°□⊣⊜□⊸≠@\s
≡◇(&p$"_ _"⊃(°□Day|Bar)) Lines
&p $"_ days, _ arguments" ⧻Lines ⧻↘1&args
