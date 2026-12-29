# Why take a tablet every 8 hours? How much of a medicine is in the body,
# when each tablet has 100 mg and the body removes half of it in 6 hours.
from collections.abc import Iterator
from itertools import islice


def body(dose: float, every: int, half_life: float) -> Iterator[tuple[int, float]]:
    """The hour and the amount, without an end: the generator remembers both."""
    hour, amount = 0, 0.0
    while True:
        if hour % every == 0:
            amount += dose
        yield hour, amount
        amount *= 0.5 ** (1 / half_life)
        hour += 1


for hour, amount in islice(body(dose=100, every=8, half_life=6), 0, 41, 2):
    print(f"{hour:2} h {'█' * round(amount / 8)} {amount:.0f} mg")
