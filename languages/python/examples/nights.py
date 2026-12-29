from dataclasses import dataclass


@dataclass
class Night:
    """Times count from noon, so that midnight does not cut a night in two."""

    asleep: float
    awake: float

    @property
    def hours(self) -> float:
        return self.awake - self.asleep


def since_noon(clock: str) -> float:
    hours, minutes = clock.split(":")
    return (int(hours) + int(minutes) / 60 - 12) % 24
