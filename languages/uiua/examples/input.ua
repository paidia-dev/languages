# &rs reads the input text, &args has the program's name and its arguments.
# Type a number on each line of the input: the program adds them up.
Numbers ← ≡◇⋕⊜□⊸≠@\n &rs∞0
&p $"_ numbers, _ in all" ⊃⧻/+Numbers

&p $"_ arguments" ⊸⧻↘1&args
≡◇&p
