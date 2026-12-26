# This flake's own playgrounds directory, and the checks of its flake module
# (modules/flake-module.nix; the framework's docs/plan.md D17, D19, D70, D72).
#
#   packages.playgrounds    every language this flake builds, as a directory
#                           (`lib.mkPlaygrounds')
#   checks.playgrounds      it assembles, and index.json lists each package
#   checks.flake-module     a consumer flake that enables the same languages
#                           through flakeModules.default gets the same packages,
#                           locks only nixpkgs, flake-parts and the framework
#                           (the root's three inputs: the languages' inputs are
#                           the partition's), and `engine', `id' and `aliases'
#                           name languages
#   checks.flake-module-names   `engine', `id', `aliases' and `package' name
#                           languages
#   checks.flake-module-merge   two modules' engine arguments merge
#   checks.partition-pins   the partition's nixpkgs and flake-parts are the
#                           root's revisions (nix/inputs/flake.lock)
#   checks.all-systems-eval every system's packages, checks and dev shell
#                           evaluate to a derivation path, so that nothing
#                           reads a build's output at evaluation time on the
#                           wrong system (the framework's D4)
{
  inputs,
  lib,
  self,
  cp,
  packageIds,
  ...
}:
let
  rootLock = lib.importJSON ../../flake.lock;
  partitionLock = lib.importJSON ../../nix/inputs/flake.lock;
in
{
  perSystem =
    {
      config,
      pkgs,
      system,
      ...
    }:
    let
      # A consumer flake of this one: its own inputs are those of the root.
      consumer =
        modules:
        inputs.flake-parts.lib.mkFlake
          {
            inputs = {
              inherit (inputs) nixpkgs flake-parts;
              self = {
                outPath = ./.;
                inputs = { };
              };
            };
          }
          {
            debug = true;
            systems = [ system ];
            imports = [ self.flakeModules.default ] ++ modules;
            perSystem._module.args.pkgs = pkgs;
          };

      # What the root's lock holds: a consumer that makes nixpkgs and
      # flake-parts follow adds this flake's node and the framework's to its own.
      rootNodes = lib.attrNames (removeAttrs rootLock.nodes [ "root" ]);
    in
    {
      packages.playgrounds = cp.mkPlaygrounds pkgs {
        packages = map (id: config.packages.${id}) packageIds;
      };

      checks.playgrounds = cp.checkPlaygrounds pkgs config.packages.playgrounds;

      checks.flake-module =
        let
          site = consumer [
            {
              perSystem.paidia.languages = lib.genAttrs packageIds (_: {
                enable = true;
              });
            }
          ];
          # A consumer's lock: its root, this flake's node, the framework's and
          # the two inputs that follow, never the partition's.
          expectedNodes = [
            "flake-parts"
            "nixpkgs"
            "paidia"
          ];
        in
        assert lib.assertMsg (lib.sort lib.lessThan rootNodes == expectedNodes)
          "the root flake.lock holds ${toString rootNodes}, not only nixpkgs, flake-parts and paidia: a consumer's lock grows";
        assert lib.assertMsg (
          lib.attrNames rootLock.nodes.root.inputs == expectedNodes
        ) "the root flake has inputs beyond nixpkgs, flake-parts and paidia";
        pkgs.runCommand "check-flake-module" { nativeBuildInputs = [ pkgs.jq ]; } ''
          sorted() { jq -S '.packages | sort_by(.id)' "$1/index.json"; }
          diff <(sorted ${
            site.allSystems.${system}.packages.playgrounds
          }) <(sorted ${config.packages.playgrounds})
          touch $out
        '';

      # A language by `engine', `id' and `aliases', and an entry with a package:
      # evaluated, not built (the packages are named by their ids).
      checks.flake-module-names =
        let
          site = consumer [
            {
              perSystem.paidia.languages = {
                ocaml.enable = true;
                ocaml-optics = {
                  engine = "ocaml";
                  aliases = [ "optics" ];
                };
                py = {
                  engine = "python";
                  name = "Python 3";
                };
                theirs = {
                  package = config.packages.lua;
                  id = "theirs";
                };
              };
            }
          ];
          made = site.allSystems.${system}.paidia.languagePackages;
        in
        assert lib.assertMsg (
          lib.attrNames made == [
            "ocaml"
            "ocaml-optics"
            "py"
            "theirs"
          ]
        ) "languages: ${toString (lib.attrNames made)}";
        assert lib.assertMsg (made.ocaml.name == "playground-ocaml") "ocaml: ${made.ocaml.name}";
        assert lib.assertMsg (
          made.ocaml-optics.name == "playground-ocaml-optics"
        ) "ocaml-optics: ${made.ocaml-optics.name}";
        assert lib.assertMsg (made.py.name == "playground-py") "py: ${made.py.name}";
        assert lib.assertMsg (made.theirs.name == "playground-theirs") "theirs: ${made.theirs.name}";
        pkgs.runCommand "check-flake-module-names" { } "touch $out";

      # Two modules add to one engine's collections: their values merge.
      checks.flake-module-merge =
        let
          site = consumer [
            {
              perSystem.paidia.languages = {
                ocaml.libraries = [ "a" ];
                koka.sources.x = "x.kk";
                haskell.libraries = [ "lens" ];
              };
            }
            {
              perSystem.paidia.languages = {
                ocaml.libraries = [ "b" ];
                koka.sources.y = "y.kk";
                haskell.libraries = _: [ "optics" ];
                haskell.language = "GHC2021";
              };
            }
          ];
          merged = site.allSystems.${system}.paidia.languages;
          got = {
            ocaml = lib.sort lib.lessThan merged.ocaml.libraries;
            koka = merged.koka.sources;
            # A list beside a function of the package set is one such function.
            haskell = lib.sort lib.lessThan (merged.haskell.libraries { });
            inherit (merged.haskell) language;
          };
          want = {
            ocaml = [
              "a"
              "b"
            ];
            koka = {
              x = "x.kk";
              y = "y.kk";
            };
            haskell = [
              "lens"
              "optics"
            ];
            language = "GHC2021";
          };
        in
        assert lib.assertMsg (got == want) "merged engine arguments: ${builtins.toJSON got}";
        pkgs.runCommand "check-flake-module-merge" { } "touch $out";

      # The partition's inputs that the root also has are at the root's revisions.
      checks.partition-pins =
        let
          pinned =
            name:
            rootLock.nodes.${name}.locked == partitionLock.nodes.${name}.locked
            || throw "nix/inputs/flake.lock has ${name} at another revision than flake.lock: nix flake update --flake ./nix/inputs ${name}, or nix flake lock --update-input in the root";
        in
        assert lib.all pinned [
          "nixpkgs"
          "flake-parts"
        ];
        pkgs.runCommand "check-partition-pins" { } "touch $out";

      checks.all-systems-eval =
        let
          # OxCaml's opam packages are solved by opam-nix, which imports the
          # solver's output from a derivation: evaluating that for a system
          # that cannot build here fails, whatever this repository does. The
          # OxCaml package and what holds every language are left out; every
          # other output, Gleam's and ty's crates included, is read as a
          # derivation path alone.
          opamBound =
            name:
            lib.hasInfix "oxcaml" name
            || lib.hasPrefix "e2e-" name
            || lib.elem name [
              "language-inputs"
              "docs-languages"
              "licence-names"
              "outdated"
              "titles"
              "toolchains"
              "cache-parts"
              "playgrounds"
              "flake-module"
              "site"
              "playgrounds-site"
              "npm"
              "npm-packages"
              "npm-tarballs"
              "answers"
              "long-print"
              "no-input"
            ];
          systems = lib.attrNames self.packages;
          paths = lib.concatMap (
            s:
            lib.concatMap
              (
                output:
                lib.mapAttrsToList (_: drv: drv.drvPath) (
                  # Not itself: its text would hold its own path.
                  lib.filterAttrs (n: _: n != "all-systems-eval" && !opamBound n) (self.${output}.${s} or { })
                )
              )
              [
                "packages"
                "checks"
                "devShells"
              ]
          ) systems;
        in
        pkgs.writeText "all-systems-eval" (
          lib.concatMapStringsSep "\n" builtins.unsafeDiscardStringContext paths
        );
    };
}
