from collections.abc import Iterator


def fibonacci() -> Iterator[int]:
    a, b = 0, 1
    while True:
        yield a
        a, b = b, a + b


for index, value in zip(range(10), fibonacci()):
    print(f"fib({index:>2}) = {value:>2}")

total = sum(value for _, value in zip(range(10), fibonacci()))
print(f"{total=}")
