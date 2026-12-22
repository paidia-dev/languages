# Checks of the engines' arguments that need no build of a language
# (modules/languages, the framework's docs/plan.md D70). Each is evaluated, so a failure is
# an evaluation error with the difference.
#
#   checks.module-sources   Koka's and Effekt's `sources': a file, a directory
#                           by relative paths, a root module beside its
#                           directory (languages/_module-sources.nix)
#   checks.module-inputs    the same of a flake's input
#   checks.library-arguments
#                           a site's `libraries' and `sources': what a library
#                           needs comes with it once; a name that is not
#                           there, or there twice, is an error
#                           (languages/_libraries.nix)
{ lib, ... }:
{
  perSystem =
    { pkgs, ... }:
    let
      fixtures = ../../tests/module-sources;
      modules = import ../languages/_module-sources.nix { inherit lib; };
      got = lib.mapAttrs (_: toString) (
        modules "kk" {
          my = fixtures + "/my";
          alone = fixtures + "/solo.kk";
        }
      );
      want = {
        my = toString (fixtures + "/my.kk");
        "my/a" = toString (fixtures + "/my/a.kk");
        "my/sub/b" = toString (fixtures + "/my/sub/b.kk");
        alone = toString (fixtures + "/solo.kk");
      };

      # Libraries as a set of nixpkgs has them: `b' needs `a'.
      library = name: version: needs: {
        inherit version needs;
        pname = name;
        outPath = "/${name}-${version}";
      };
      set = rec {
        a = library "a" "1" [ ];
        b = library "b" "1" [ a ];
      };
      libraries =
        libraries: sources:
        import ../languages/_libraries.nix { inherit lib pkgs; } {
          language = "test";
          inherit libraries sources set;
          setName = "the set";
          needs = l: l.needs;
          scripts = [ ];
        };
      names =
        given: map (l: l.name + " for " + l.neededBy or "the site") (builtins.fromJSON given).libraries;
      builds = libraries: sources: (builtins.tryEval (given libraries sources)).success;
      given = l: sources: (libraries l sources).built.given;
      source = fixtures + "/solo.kk";
    in
    {
      # Also from a flake's input, whose paths are strings of the store.
      checks.module-inputs =
        assert
          lib.attrNames (
            modules "kk" {
              my = {
                outPath = "${fixtures}/my";
              };
            }
          ) == [
            "my"
            "my/a"
            "my/sub/b"
          ];
        pkgs.runCommand "check-module-inputs" { } "touch $out";

      checks.library-arguments =
        assert
          names (given [ "b" set.a "b" ] { }) == [
            "b for the site"
            "a for b"
          ];
        assert (libraries [ ] { }).files [ ".x" ] == [ "libraries.json" ];
        assert
          (libraries [ "a" ] { }).files [ ".x" ] == [
            "libraries.json"
            "libraries/*.x"
          ];
        assert builds [ "a" ] { mine = source; };
        # A name that is not there, two versions of one library, and a source of a library's name.
        assert !builds [ "c" ] { };
        assert
          !builds [
            "b"
            (library "a" "2" [ ])
          ] { };
        assert !builds [ "b" ] { a = source; };
        pkgs.runCommand "check-library-arguments" { } "touch $out";

      checks.module-sources =
        assert lib.assertMsg (got == want) "module names: ${builtins.toJSON got}";
        pkgs.runCommand "check-module-sources" { } "touch $out";
    };
}
