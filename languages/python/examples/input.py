# A quiz on capitals. The answers are the lines of the input. With no input
# given, the program asks for a line where the browser can wait for one.
import sys

capitals = {"Australia": "Canberra", "Canada": "Ottawa", "Morocco": "Rabat"}

# The arguments, if there are any, are the countries to ask for.
asked = sys.argv[1:] or list(capitals)
points = 0
for country in asked:
    answer = input(f"The capital of {country}? ").strip()
    right = capitals.get(country, "no country that I know")
    if answer.casefold() == right.casefold():
        points += 1
        print(f"{answer} is right.")
    else:
        print(f"No, it is {right}.")

print(f"{points} of {len(asked)}")
