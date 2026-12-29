# How crowded is a country? The numbers lie in a file of JSON beside the
# code, the formula in a file of Nix. (People: United Nations, 2023.)
let
  density = import ./density-of.nix;
  countries = builtins.fromJSON (builtins.readFile ./countries.json);
  say = _: country: "${toString (density country)} people on a km²";
in
builtins.mapAttrs say countries
