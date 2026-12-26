let
  lib = import <nixpkgs/lib>;
  inherit (import ./main.nix) total;
in
lib.runTests {
  testAddsTheNumbers = {
    expr = total [
      1
      2
      3
    ];
    expected = 6;
  };
  testOrderDoesNotMatter = {
    expr = total [
      3
      1
      2
    ];
    expected = total [
      1
      2
      3
    ];
  };
  testNothingIsZero = {
    expr = total [ ];
    expected = 0;
  };
}
