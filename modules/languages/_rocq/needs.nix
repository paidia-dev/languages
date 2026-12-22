# The Rocq libraries that a package of nixpkgs' `rocqPackages' needs (../_libraries.nix, L61): those
# it propagates, which nixpkgs names by the Rocq they are for (`rocq9.1-stdpp-1.13.0'), without the
# Standard Library, which each Rocq package has.
library:
builtins.filter (
  p: builtins.match "(rocq|coq)[0-9.]+-.*" (p.name or "") != null && (p.pname or "") != "stdlib"
) (library.propagatedBuildInputs or [ ])
