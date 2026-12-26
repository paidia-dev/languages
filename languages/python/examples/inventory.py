from dataclasses import dataclass


@dataclass
class Item:
    name: str
    count: int
    price: float


def worth(items: list[Item]) -> float:
    return sum(item.count * item.price for item in items)
