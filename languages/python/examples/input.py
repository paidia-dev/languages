import sys

# Standard input and the arguments are the fields below the code (`inputs`). With no
# input given, the program asks for a line where the browser can wait for one.
name = sys.stdin.readline().strip() or "world"
print(f"Hello, {name}!")
print("Arguments:", sys.argv[1:])
