# Abella, from its release source (GPL-3.0-only), built with nixpkgs' OCaml:
#
#   web      the prover's library (abella_lib) with the package's adapter
#            (languages/abella/playground), compiled by wasm_of_ocaml and by
#            js_of_ocaml: abella_playground.bc.wasm.js with its .assets, and
#            abella_playground.bc.js; and specifications.json, the .sig and
#            .mod files of Abella's own examples
#   native   Abella's own command, unpatched, with its examples: what the
#            checks compare the package with
#
# Two patches, of `web' alone:
#
#   poll.patch   a command that takes too long ends with a message: a worker has
#                no signals.
#   names.patch  the counters behind the names Abella makes up (?4, _2) can be
#                read and set: its own snapshots leave them out, and a text
#                would print other names each time it is checked.
{ pkgs, root }:
let
  inherit (pkgs) lib ocamlPackages;
  version = "2.1.0.2";

  src = pkgs.fetchzip {
    url = "https://github.com/abella-prover/abella/archive/refs/tags/v${version}.tar.gz";
    hash = "sha256-3Ca7HrZmNJdO6DHiw9csbbAJzIqTlGNPutrQ45ft3WQ=";
  };

  common = {
    inherit version src;
    strictDeps = true;
    nativeBuildInputs = [
      ocamlPackages.ocaml
      ocamlPackages.findlib
      ocamlPackages.dune_3
      ocamlPackages.menhir
    ];
    buildInputs = [
      ocamlPackages.base64
      ocamlPackages.cmdliner
      ocamlPackages.ppxlib
      ocamlPackages.re
      ocamlPackages.yojson
    ];
    DUNE_CACHE = "disabled";
  };
in
{
  inherit version;

  # Of the libraries `web' links.
  licences = import ../_ocaml-licences.nix {
    inherit pkgs;
    id = "abella";
    module = "modules/languages/_abella/engine.nix";
    parts = [
      {
        name = "Abella ${version}";
        licence = "GPL-3.0-only";
        url = "https://github.com/abella-prover/abella/archive/refs/tags/v${version}.tar.gz";
      }
    ];
    packages = [
      "base64"
      "re"
      "yojson"
    ];
    fzstd = true;
    changes = [
      ./poll.patch
      ./names.patch
    ];
  };

  web = pkgs.stdenv.mkDerivation (
    common
    // {
      pname = "playground-abella-engine";
      nativeBuildInputs = common.nativeBuildInputs ++ [
        ocamlPackages.js_of_ocaml-compiler
        ocamlPackages.wasm_of_ocaml-compiler
        pkgs.binaryen # wasm_of_ocaml runs its tools
        pkgs.nodejs_24 # specifications.ts
        pkgs.removeReferencesTo
      ];
      buildInputs = common.buildInputs ++ [ ocamlPackages.js_of_ocaml ];
      patches = [
        ./poll.patch
        ./names.patch
      ];
      patchFlags = [
        "-p1"
        "-F0"
      ];
      postPatch = ''
        patchShebangs .
        cp -r ${root + "/playground"} playground
        chmod -R u+w playground
      '';
      buildPhase = ''
        runHook preBuild
        export HOME=$TMPDIR
        dune build --profile release --root . \
          ./playground/abella_playground.bc.wasm.js ./playground/abella_playground.bc.js
        runHook postBuild
      '';
      installPhase = ''
        runHook preInstall
        built=_build/default/playground
        assets=abella_playground.bc.wasm.assets
        mkdir -p $out/$assets
        install -m644 $built/abella_playground.bc.{js,wasm.js} $out/
        install -m644 $built/$assets/*.wasm $out/$assets/
        node ${root + "/specifications.ts"} examples > $out/specifications.json
        install -m644 LICENSE $out/abella.LICENSE
        find $out -type f -exec remove-references-to -t ${ocamlPackages.ocaml} {} +
        runHook postInstall
      '';
    }
  );

  native = pkgs.stdenv.mkDerivation (
    common
    // {
      pname = "abella";
      postPatch = "patchShebangs .";
      buildPhase = ''
        runHook preBuild
        export HOME=$TMPDIR
        dune build --profile release --root . ./bin/abella.exe
        runHook postBuild
      '';
      installPhase = ''
        runHook preInstall
        install -Dm755 _build/default/bin/abella.exe $out/bin/abella
        cp -r examples $out/examples
        runHook postInstall
      '';
      meta.license = lib.licenses.gpl3Only;
    }
  );
}
