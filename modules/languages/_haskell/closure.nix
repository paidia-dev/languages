# The Haskell packages a playground adds to GHC's boot libraries: the
# requested packages and, below them, their library dependencies
# (`propagatedBuildInputs'), each as
# `{ pname, version, local, src, prepare, flags }'. GHC's own libraries are
# `null' in nixpkgs' set and so left out. `prepare' is the package's
# `prePatch', `patches' and `postPatch' as one shell script (the revised
# .cabal file that nixpkgs applies is in the first), run in the unpacked
# sources; `flags' are the `-f' flags nixpkgs configures it with.
#
# A requested package is one of
#
#   "lens"                        a name in `pkgs.haskellPackages'
#   hs.lens                       a package of any Haskell package set, such
#                                 as `hs.callCabal2nix "name" ./dir { }' (its
#                                 `src' may be a directory)
#   { name, src, dependencies }   a cabal package from the directory `src'
#                                 (a path or a flake input), whose
#                                 `<name>.cabal' sits at its root. Its version
#                                 is the .cabal file's, read at build time, so
#                                 it is `version = null' here. Its
#                                 `dependencies' (names or packages, as in
#                                 this list) are built too, without being
#                                 imported themselves; a package it needs that
#                                 is not a boot library goes there or beside
#                                 it in the list.
#
# Result: `{ packages, names }': the closure, and the names the solver is
# asked for.
{ lib, pkgs }:
requested:
let
  hs = pkgs.haskellPackages;
  isLocal = p: builtins.isAttrs p && !(lib.isDerivation p) && p ? src;
  # A name, or a package of any package set.
  resolve =
    p:
    if builtins.isString p then
      hs.${p} or (throw "mkHaskellEngine: haskellPackages has no package `${p}'")
    else
      p;
  isReal = p: p != null && p ? pname;
  deps = p: builtins.filter isReal (p.drvAttrs.propagatedBuildInputs or [ ]);
  entry = p: {
    key = if isLocal p then "local:${p.name}" else p.name;
    pkg = p;
  };
  start = map (p: if isLocal p then p else resolve p) requested;
  closure = lib.genericClosure {
    startSet = map entry (builtins.filter (p: isLocal p || isReal p) start);
    operator =
      x:
      map entry (
        builtins.filter (p: isLocal p || isReal p) (
          if isLocal x.pkg then map resolve (x.pkg.dependencies or [ ]) else deps x.pkg
        )
      );
  };
  describe =
    p:
    if isLocal p then
      {
        pname = p.name;
        version = null;
        local = true;
        inherit (p) src;
        prepare = "";
        flags = [ ];
      }
    else
      let
        a = p.drvAttrs;
      in
      {
        inherit (p) pname version src;
        local = false;
        prepare = lib.concatStringsSep "\n" (
          [ (a.prePatch or "") ]
          ++ map (patch: "patch -p1 < ${patch}") (a.patches or [ ])
          ++ [ (a.postPatch or "") ]
        );
        flags = builtins.filter (f: lib.hasPrefix "-f" f) (a.configureFlags or [ ]);
      };
in
{
  packages = map (x: describe x.pkg) closure;
  names = map (p: if isLocal p then p.name else p.pname) (
    builtins.filter (p: isLocal p || isReal p) start
  );
}
