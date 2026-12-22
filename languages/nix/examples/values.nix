# Attribute sets, functions and strings: the language alone.
let
  double = x: 2 * x;
  greet =
    {
      name,
      greeting ? "Hello",
    }:
    "${greeting}, ${name}!";
  numbers = [
    1
    2
    3
    4
  ];
in
{
  doubled = map double numbers;
  sum = builtins.foldl' builtins.add 0 numbers;
  message = greet { name = "Ada"; };
  # Only what is asked for is evaluated.
  first = builtins.head [
    "one"
    (throw "never evaluated")
  ];
}
