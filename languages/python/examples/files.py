# inventory.py and stock.csv stand beside this program.
import csv

from inventory import Item, worth

with open("stock.csv", newline="") as file:
    items = [Item(row["name"], int(row["count"]), float(row["price"])) for row in csv.DictReader(file)]

for item in items:
    print(f"{item.name:<8}{item.count:>4}")
print(f"All of it is worth {worth(items):.2f}.")
