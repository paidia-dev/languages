# The npm packages that one language's worker is bundled from, where nothing else in this repository
# uses them: they are fetched by version and hash, and are not in package-lock.json.
#
#   import ./_npm-tarballs.nix { inherit lib pkgs; } "ink" libraries  ->  {
#     directory    each package unpacked under its name: a `node_modules'
#     toolchains   a row of each for `outdated' (modules/dev/outdated.nix)
#   }
#
# `libraries' is `{ "<name>" = { version; hash; }; }', with the hash as npm's registry names it
# (`dist.integrity').
{ lib, pkgs }:
language: libraries: {
  directory = pkgs.runCommand "${language}-libraries" { } (
    lib.concatStrings (
      lib.mapAttrsToList (
        name:
        { version, hash }:
        let
          tarball = pkgs.fetchurl {
            url = "https://registry.npmjs.org/${name}/-/${baseNameOf name}-${version}.tgz";
            inherit hash;
          };
        in
        ''
          mkdir -p $out/${name}
          tar xzf ${tarball} --strip-components=1 -C $out/${name}
        ''
      ) libraries
    )
  );

  toolchains = lib.mapAttrs (
    name:
    { version, ... }:
    {
      source = "npm:${name}";
      languages = [ language ];
      inherit version;
      tag = "*";
    }
  ) libraries;
}
