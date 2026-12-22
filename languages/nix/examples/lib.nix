# nixpkgs' library of functions.
let
  lib = import <nixpkgs/lib>;

  packages = {
    hello = {
      version = "2.12";
      free = true;
    };
    editor = {
      version = "1.0";
      free = false;
    };
    shell = {
      version = "5.2";
      free = true;
    };
  };
in
{
  free = lib.attrNames (lib.filterAttrs (_: p: p.free) packages);
  names = lib.mapAttrsToList (name: p: "${name}-${p.version}") packages;
  newer = lib.versionAtLeast packages.shell.version "5.0";
  flags = lib.cli.toCommandLineShellGNU { } {
    verbose = true;
    output = "result";
  };
}
