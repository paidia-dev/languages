# lib.ocamlCheck pkgs, the Check library (languages/ocaml/check) as the
# findlib package `playground-check' (module `Check'), built with
# `pkgs.ocamlPackages', for a site's native OCaml: the same Check API its
# exercises' tests use in the reader's toplevel (the framework's docs/plan.md D60). A root
# module, because `lib' is not partitioned (flake.nix) and this needs none of
# the partition's inputs. `packages.ocaml-check' is the same
# (modules/languages/ocaml.nix).
{ lib, ... }:
let
  root = ../languages/ocaml;

  ocamlCheck =
    pkgs:
    pkgs.ocamlPackages.buildDunePackage {
      pname = "playground-check";
      version = "0.1.0";
      src = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/dune-project")
          (root + "/check")
        ];
      };
      propagatedBuildInputs = [ pkgs.ocamlPackages.qcheck-core ];
      meta.license = lib.licenses.gpl3Plus;
    };
in
{
  config.flake.lib = { inherit ocamlCheck; };
}
