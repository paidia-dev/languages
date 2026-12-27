# What `cache-push' (devshell.nix) pushes to the binary cache: the packages, and the parts that a site
# with libraries of its own builds a package from (docs/plan.md L7, L65).
#
#   checks.cache-parts   the list, a line for each output: its store path, `<derivation>^<output>' and
#                        who takes it. languages/cache-parts.ts finds the parts in the derivation files:
#                        nothing is built. The check fails when a language takes libraries and its
#                        checks name no sites, unless `left' has it, and when a package of this
#                        flake is a part that only one of the sites has.
#
# The parts are found from two or more packages with libraries for each language, each with others:
# `passthru.sites' of its `checks.<id>-libraries' (_libraries-check.nix gives them), `-sources' or
# `-packages'. What two sites have in common is no site's own. So where a language has more than one
# kind of library, each kind is in two of its sites.
{ lib, packageIds, ... }:
{
  perSystem =
    { config, pkgs, ... }:
    let
      # The languages whose parts are not pushed: they are large for the time they spare. The size is
      # compressed, the time is that of building the parts. A site that adds libraries builds them.
      left = {
        oxcaml = "1386 MB, 60 minutes";
        haskell = "1182 MB, 5 minutes";
        lean = "815 MB, under a minute: the compiler is in nixpkgs' cache";
        go = "165 MB, 7 minutes";
        rocq-server = "95 MB, 1 minute";
        rocq = "40 MB, under a minute";
        csharp = "31 MB, under a minute";
        fsharp = "31 MB, under a minute";
        typescript = "14 MB, under a minute";
      };

      ids = packageIds ++ [
        "lean"
        "rocq-server"
      ];

      # A check's name begins with its language's id.
      sites = lib.filterAttrs (_: given: given != [ ]) (
        lib.genAttrs (lib.subtractLists (lib.attrNames left) ids) (
          id:
          let
            own = lib.filterAttrs (name: _: lib.hasPrefix "${id}-" name) config.checks;
            given = lib.concatMap (check: check.sites or [ ]) (lib.attrValues own);
            takes = lib.any (kind: own ? "${id}-${kind}") [
              "libraries"
              "packages"
              "sources"
            ];
          in
          assert lib.assertMsg (takes -> given != [ ])
            "${id} takes libraries, and its checks have no `passthru.sites': `cache-push' would leave out what a site builds from. Name two packages with libraries there, or the language in `left' of modules/dev/cache.nix.";
          given
        )
      );
      # A derivation's file, not its outputs: nothing is built.
      file = package: builtins.unsafeDiscardOutputDependency package.drvPath;
    in
    {
      checks.cache-parts =
        pkgs.runCommand "cache-parts"
          {
            nativeBuildInputs = [ pkgs.nodejs_26 ];
            given = builtins.toJSON {
              packages = file config.packages.playgrounds;
              sites = lib.mapAttrs (_: map file) sites;
              named = map file (lib.attrValues config.packages);
            };
            passAsFile = [ "given" ];
          }
          ''
            node ${../../languages/cache-parts.ts} $givenPath > $out
          '';
    };
}
