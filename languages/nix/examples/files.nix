# Files beside the code, by their paths from it: one with an expression, one with data.
let
  total = import ./total.nix;
  prices = builtins.fromJSON (builtins.readFile ./prices.json);
in
{
  inherit prices;
  total = total prices;
}
