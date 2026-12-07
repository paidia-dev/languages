import sys

# Standard input and the arguments are the fields below the code (`inputs`).
name = sys.stdin.readline().strip() or "world"
print(f"Hello, {name}!")
print("Arguments:", sys.argv[1:])
