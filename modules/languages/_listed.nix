# The names of a site's own packages in a language's description, which may have 500 characters: as
# many as fit into 200, then how many there are beside them.
#
#   import ./_listed.nix { inherit lib; } [ "numpy 2.4.0" "pandas 3.0.1" ]
{ lib }:
names:
let
  # The longest beginning of the list that fits.
  fitting = lib.findFirst (
    count: lib.stringLength (lib.concatStringsSep ", " (lib.take count names)) <= 200
  ) 0 (lib.reverseList (lib.range 0 (lib.length names)));
  more = lib.length names - fitting;
in
lib.concatStringsSep ", " (lib.take fitting names)
+ lib.optionalString (more > 0) " and ${toString more} more"
