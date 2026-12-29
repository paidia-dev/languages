# How many people must meet before two of them share a birthday?
different = 1.0  # the chance that all have different birthdays

for people in range(1, 58):
    different *= (365 - people + 1) / 365
    if people % 4 == 3:
        shared = 1 - different
        bar = "█" * round(24 * shared)
        print(f"{people:3} {bar:·<24} {shared:4.0%}")
