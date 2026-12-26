# Your code: Check runs the exercise's tests on it.
let
  total = builtins.foldl' (sum: number: sum + number) 0;
in
{
  inherit total;
  example = total [
    1
    2
    3
  ];
}
