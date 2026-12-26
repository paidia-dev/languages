# The names of a site's own packages in a language's description, which may have 500 characters: as
# many as fit, then how many there are beside them: 200 characters at most, with these words.
#
#   import ./_listed.nix { inherit lib; } [ "numpy 2.4.0" "pandas 3.0.1" ]
{ lib }:
names:
let
  all = lib.length names;
  first =
    count:
    lib.concatStringsSep ", " (lib.take count names)
    + lib.optionalString (count < all) " and ${toString (all - count)} more";
in
# The longest beginning of the list that fits.
first (
  lib.findFirst (count: lib.stringLength (first count) <= 200) 0 (lib.reverseList (lib.range 0 all))
)
