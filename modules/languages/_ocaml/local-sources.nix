# A site's own dune libraries in the OCaml and OxCaml toplevels (the framework's docs/plan.md
# D70, B17): `sources = { name = ./dir; }', where `./dir' is a dune library
# (a `dune' file with `(library (name <name>))' and its modules). Each is
# copied into the build tree as `vendor/<name>', so that dune builds it with
# the toplevel; its units are exported by the toplevel beside the findlib
# libraries', and its interfaces embedded for Merlin (languages/ocaml/lsp).
#
# `{ names, postPatch }': the libraries' names, and the shell that adds them
# to the packages' shared dune project, run in its root after the findlib
# libraries are in `toplevel/dune' and `toplevel-wasm/dune'.
{ lib, pkgs }:
sources:
let
  names = lib.attrNames sources;
  # Each local library's compiled interfaces, in the build tree.
  objs = name: "../vendor/${name}/.${name}.objs/byte";
  # A unit's name is its interface's file name, capitalised.
  localUnitsRule = pkgs.writeText "local-units.dune" ''

    (rule
     (target local-units.txt)
     (deps ${lib.concatMapStringsSep " " (n: "(glob_files ${objs n}/*.cmi)") names})
     (action
      (with-stdout-to
       %{target}
       (run bash -c "for f in ${
         lib.concatMapStringsSep " " (n: "${objs n}/*.cmi") names
       }; do b=$(basename $f .cmi); echo ''${b^}; done"))))
  '';
in
{
  inherit names;
  postPatch =
    lib.concatStrings (
      lib.mapAttrsToList (name: path: ''
        mkdir -p vendor
        cp -r --no-preserve=mode ${path} vendor/${name}
      '') sources
    )
    + lib.optionalString (names != [ ]) ''
      cat ${localUnitsRule} >> toplevel/dune
      substituteInPlace toplevel/dune \
        --replace-fail '(cat %{dep:units.txt})' '(cat %{dep:units.txt}) (cat %{dep:local-units.txt})' \
        --replace-fail '(echo "-I' '(echo "${lib.concatMapStrings (n: "-I\\n${objs n}\\n") names}-I'
      substituteInPlace lsp/dune \
        --replace-fail '(glob_files ../check/.check.objs/byte/*.{cmi,cmti}))' '(glob_files ../check/.check.objs/byte/*.{cmi,cmti}) ${
          lib.concatMapStringsSep " " (n: "(glob_files ${objs n}/*.{cmi,cmti,cmt})") names
        })' \
        --replace-fail '  (run' '  (setenv EMBED_LOCAL "${lib.concatMapStringsSep " " objs names}" (run' \
        --replace-fail '   cmis)))' '   cmis))))'
    '';
}
