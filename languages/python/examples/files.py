# How long did you sleep? nights.py and sleep.csv stand beside this program.
import csv

from nights import Night, since_noon

with open("sleep.csv", newline="") as file:
    week = {
        row["night"]: Night(since_noon(row["asleep"]), since_noon(row["awake"]))
        for row in csv.DictReader(file)
    }

print("    22  0   2   4   6   8   10")
for name, night in week.items():
    # Two characters are an hour, and the chart begins at ten in the evening.
    start, end = round(2 * (night.asleep - 10)), round(2 * (night.awake - 10))
    print(name, " " * start + "█" * (end - start), f"{night.hours:.1f}")

mean = sum(night.hours for night in week.values()) / len(week)
print(f"\nOn average {mean:.1f} hours a night")
