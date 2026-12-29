let
  lib = import <nixpkgs/lib>;
  inherit (import ./main.nix) next;
in
lib.runTests {
  testAfterFourComesFive = {
    expr = next "1.4";
    expected = "1.5";
  };
  testAfterNineComesTen = {
    expr = next "1.9";
    expected = "1.10";
  };
  testARepairDoesNotCount = {
    expr = next "2.3.7";
    expected = "2.4";
  };
}
