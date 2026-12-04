# Checks of the engines' arguments that need no build of a language
# (modules/languages, the framework's docs/plan.md D70). Each is evaluated, so a failure is
# an evaluation error with the difference.
#
#   checks.module-sources   Koka's and Effekt's `sources': a file, a directory
#                           by relative paths, a root module beside its
#                           directory (languages/_module-sources.nix)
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
    in
    {
      checks.module-sources =
        assert lib.assertMsg (got == want) "module names: ${builtins.toJSON got}";
        pkgs.runCommand "check-module-sources" { } "touch $out";
    };
}
