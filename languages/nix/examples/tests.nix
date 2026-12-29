# The version after this one: 1.4 is followed by 1.5, and 1.9 by 1.10.
# Check runs the exercise's tests on your code.
let
  next =
    version:
    let
      parts = builtins.splitVersion version;
      major = builtins.elemAt parts 0;
      minor = builtins.fromJSON (builtins.elemAt parts 1);
    in
    "${major}.${toString (minor + 1)}";
in
{
  inherit next;
  example = next "1.9";
}
