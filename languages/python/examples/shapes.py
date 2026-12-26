from dataclasses import dataclass
from math import pi


@dataclass(frozen=True)
class Circle:
    radius: float


@dataclass(frozen=True)
class Rectangle:
    width: float
    height: float


Shape = Circle | Rectangle


def area(shape: Shape) -> float:
    match shape:
        case Circle(radius):
            return pi * radius**2
        case Rectangle(width, height):
            return width * height


for shape in (Circle(1), Rectangle(3, 4), Rectangle(2, 2)):
    print(f"{shape} has the area {area(shape):.2f}")

# Dataclasses with the same values are equal.
print(Rectangle(2, 2) == Rectangle(height=2, width=2))
