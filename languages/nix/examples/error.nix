# An error comes with its trace. `builtins.trace` prints while Nix evaluates.
let
  sum = builtins.foldl' (a: b: builtins.trace "adding ${toString b}" (a + b)) 0;
in
{
  right = sum [
    1
    2
    3
  ];
  wrong = sum [
    1
    "two"
    3
  ];
}
