# Is 1.10 older than 1.9? The alphabet says yes, nixpkgs' library no.
let
  lib = import <nixpkgs/lib>;
  releases = lib.splitString " " "1.9 1.10 2.1 1.2.1 1.10.3 2.0";
  sorted = lib.sort lib.versionOlder releases;
  series = lib.groupBy lib.versions.major sorted;
in
{
  by_alphabet = lib.sort lib.lessThan releases;
  by_version = sorted;
  # For those who stay on a series, its newest release.
  newest = lib.mapAttrs (_: lib.last) series;
}
