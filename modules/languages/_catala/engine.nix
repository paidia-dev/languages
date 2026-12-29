# Catala, from its release sources (Apache-2.0), built with nixpkgs' OCaml by js_of_ocaml:
#
#   web       one script, catala_playground.bc.js, with upstream's interpreter for the web
#             (compiler/web) and its language server, catala-lsp, without the debugger. The server's own
#             modules are compiled as they are: languages/catala/playground stands for the channels, the
#             clock and the processes of a system.
#   licences  the texts of what the script links
#
# Three patches:
#
#   yojson.patch  Catala 1.3.2 is written for yojson 2; nixpkgs has 3, whose values have fewer forms.
#   trace.patch   the interpreter for the web takes one scope and gives its results as text. Here it runs
#                 every scope marked `#[test]', as Catala's command does, and gives the trace that the
#                 runtime keeps, as JSON, with numbers and dates written as in Catala.
#   places.patch  a message in the form for editors has a line for each place that it is about, which the
#                 form for a terminal shows and this one left out (languages/catala/engine.ts reads them).
{ pkgs, root }:
let
  inherit (pkgs) ocamlPackages;
  version = "1.3.2";
  serverVersion = "1.3.2";

  archive =
    name: version: "https://github.com/CatalaLang/${name}/archive/refs/tags/${version}.tar.gz";
  src = pkgs.fetchzip {
    url = archive "catala" version;
    hash = "sha256-LKtAuorcSWdzyBIuiIofEjU7ft+hn6JAEki+N9yFzfo=";
  };
  server = pkgs.fetchzip {
    url = archive "catala-language-server" serverVersion;
    hash = "sha256-Qy0jKnK3qSXTkpfg2OLEvjwzCaVq3iIKnjbVjgYVGMU=";
  };
  mit = "${pkgs.spdx-license-list-data.text}/text/MIT.txt";
  patches = [
    ./yojson.patch
    ./trace.patch
    ./places.patch
  ];
in
{
  inherit version;

  licences = import ../_ocaml-licences.nix {
    inherit pkgs;
    id = "catala";
    module = "modules/languages/_catala/engine.nix";
    parts = [
      {
        name = "Catala ${version}";
        licence = "Apache-2.0";
        url = archive "catala" version;
      }
      {
        name = "catala-language-server ${serverVersion}";
        licence = "Apache-2.0";
        url = archive "catala-language-server" serverVersion;
      }
    ];
    # The server and its checks are linked whole, so more is here than a run needs.
    packages = [
      "alcotest"
      "angstrom"
      "astring"
      "atdgen-runtime"
      "bigstringaf"
      "bindlib"
      "biniou"
      "camlp-streams"
      "cmdliner"
      "cstruct"
      "easy-format"
      "fmt"
      "gen"
      "hex"
      "json-data-encoding"
      "linol"
      "logs"
      "lwt"
      "menhirLib"
      "ninja_utils"
      "ocamlgraph"
      "ocolor"
      "otoml"
      "ppx_deriving"
      "ppx_deriving_yojson"
      "ppx_here"
      "ppx_yojson_conv_lib"
      "ptime"
      "re"
      "sedlex"
      "stringext"
      "trace"
      "ubase"
      "uri"
      "uucp"
      "uutf"
      "yojson"
      "zarith"
      "zarith_stubs_js"
    ];
    # Both say that they are under the MIT licence, and have no text of it.
    texts = {
      linol = [
        mit
        "${ocamlPackages.linol.src}/thirdparty/lsp/LICENSE.md"
      ];
      trace = [ mit ];
    };
    fzstd = true;
    changes = patches;
  };

  web = pkgs.stdenv.mkDerivation {
    pname = "playground-catala-engine";
    inherit version src patches;
    patchFlags = [
      "-p1"
      "-F0"
    ];
    strictDeps = true;
    nativeBuildInputs = [
      ocamlPackages.ocaml
      ocamlPackages.findlib
      ocamlPackages.dune_3
      ocamlPackages.menhir
      ocamlPackages.crunch
      ocamlPackages.atdgen
      ocamlPackages.js_of_ocaml-compiler
      ocamlPackages.cppo
      pkgs.removeReferencesTo
    ];
    buildInputs = [
      ocamlPackages.atdgen-runtime
      ocamlPackages.alcotest
      ocamlPackages.bindlib
      ocamlPackages.cmdliner
      ocamlPackages.fmt
      ocamlPackages.gen
      ocamlPackages.hex
      ocamlPackages.js_of_ocaml
      ocamlPackages.js_of_ocaml-ppx
      ocamlPackages.json-data-encoding
      ocamlPackages.linol
      ocamlPackages.logs
      ocamlPackages.lwt
      ocamlPackages.menhirLib
      ocamlPackages.ninja_utils
      ocamlPackages.ocamlgraph
      ocamlPackages.ocolor
      ocamlPackages.otoml
      ocamlPackages.ppx_deriving
      ocamlPackages.ppx_deriving_yojson
      ocamlPackages.ppx_here
      ocamlPackages.ptime
      ocamlPackages.re
      ocamlPackages.sedlex
      ocamlPackages.ubase
      ocamlPackages.uri
      ocamlPackages.uucp
      ocamlPackages.yojson
      ocamlPackages.zarith
      ocamlPackages.zarith_stubs_js
    ];
    DUNE_CACHE = "disabled";
    postPatch = ''
      patchShebangs .
      cp -r ${root + "/playground"} playground
      chmod -R u+w playground
      cp ${server}/server/src/*.ml ${server}/server/src/*.mli playground/lsp/
      cp -r ${server}/catala-atd playground/atd
      cp -r ${server}/test-case-parser/stdlib-aliases playground/aliases
      chmod -R u+w playground
      # The package that two of these name as theirs
      echo '(package (name catala-lsp) (allow_empty))' >> dune-project
      substituteInPlace dune --replace-fail 'tests-extra stdlib)' 'tests-extra stdlib playground)'
    '';
    buildPhase = ''
      runHook preBuild
      export HOME=$TMPDIR
      dune build --profile release --root . ./playground/catala_playground.bc.js
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      install -Dm644 -t $out _build/default/playground/catala_playground.bc.js
      install -m644 LICENSE.txt $out/catala.LICENSE
      find $out -type f -exec remove-references-to -t ${ocamlPackages.ocaml} {} +
      runHook postInstall
    '';
  };
}
