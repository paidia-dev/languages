# Elpi, from its release source (LGPL-2.1-or-later), built with nixpkgs' OCaml:
#
#   web      its own web runner (webrunner/), compiled by wasm_of_ocaml and by
#            js_of_ocaml: the interpreter, web_api.bc.wasm.js with its .assets
#            and web_api.bc.js; the language server elpi-lsp,
#            web_lsp_driver.bc.wasm.js with its .assets and
#            web_lsp_driver.bc.js; and builtins.json, what the documentation of
#            the builtins says, for completion
#   native   its own command, unpatched, with the programs of its test suite:
#            what the checks compare the package with
#
# Three patches:
#
#   web.patch       the interface for JavaScript gains the REPL's loop over all
#                   solutions (it has the first one only), answers on one line,
#                   the standard channels (a program's std_in, std_out and
#                   std_err are otherwise out of reach) and files to read. The
#                   builtins that open a file or run a command go through
#                   functions a host can set: a worker has neither under it. A
#                   channel that a program closed stays closed: the backends'
#                   runtimes read and write on.
#   integers.patch  a program's integers have 63 bits, as natively. OCaml's own
#                   have 32 bits in JavaScript and 31 in WebAssembly, and wrap
#                   in silence: 100000 * 100000 gave a negative number.
#   stack.patch     a list is copied, substituted in and read in a loop: with a
#                   call for each element std.rev filled a browser's stack at
#                   some 2000. And a full stack is declared an exception that
#                   Elpi's printer of terms must not catch: it gave a text that
#                   was cut, and the program went on with it.
{ pkgs, root }:
let
  inherit (pkgs) lib ocamlPackages;
  version = "4.1.4";

  common = {
    inherit version;
    src = pkgs.fetchurl {
      url = "https://github.com/LPCIC/elpi/releases/download/v${version}/elpi-${version}.tbz";
      hash = "sha256-yQg7mOXSLNP0Z1R7J8tPfhrHozisYobryiuytbB3K/8=";
    };
    strictDeps = true;
    nativeBuildInputs = [
      ocamlPackages.ocaml
      ocamlPackages.findlib
      ocamlPackages.dune_3
      ocamlPackages.menhir
      ocamlPackages.atdgen
    ];
    buildInputs = [
      ocamlPackages.atdgen
      ocamlPackages.atdgen-runtime
      ocamlPackages.findlib
      ocamlPackages.menhirLib
      ocamlPackages.ppx_deriving
      ocamlPackages.ppx_optcomp
      ocamlPackages.ppxlib
      ocamlPackages.re
      ocamlPackages.stdlib-shims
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
    id = "elpi";
    module = "modules/languages/_elpi/engine.nix";
    parts = [
      {
        name = "Elpi ${version}";
        licence = "LGPL-2.1-or-later";
        url = "https://github.com/LPCIC/elpi/releases/download/v${version}/elpi-${version}.tbz";
      }
    ];
    packages = [
      "atdgen-runtime"
      "findlib"
      "lsp"
      "menhirLib"
      "ppx_deriving"
      "ppx_yojson_conv_lib"
      "re"
      "stdlib-shims"
      "uutf"
      "yojson"
    ];
    changes = [
      ./web.patch
      ./integers.patch
      ./stack.patch
    ];
  };

  web = pkgs.stdenv.mkDerivation (
    common
    // {
      pname = "playground-elpi-engine";
      nativeBuildInputs = common.nativeBuildInputs ++ [
        ocamlPackages.js_of_ocaml-compiler
        ocamlPackages.wasm_of_ocaml-compiler
        pkgs.binaryen # wasm_of_ocaml runs its tools
        pkgs.nodejs_24 # builtins.ts
        pkgs.removeReferencesTo
      ];
      buildInputs = common.buildInputs ++ [
        ocamlPackages.js_of_ocaml
        ocamlPackages.jsonrpc
        ocamlPackages.lsp
        ocamlPackages.sel
      ];
      patches = [
        ./web.patch
        ./integers.patch
        ./stack.patch
      ];
      patchFlags = [
        "-p1"
        "-F0"
      ];
      # The runtime without its trace, the one that runs a program, is the same file: a link in
      # Elpi's repository, a copy in its release.
      postPatch = "cp src/runtime/runtime.ml src/runtime/runtime_trace_off.ml";
      buildPhase = ''
        runHook preBuild
        export HOME=$TMPDIR
        dune build --profile release --root . \
          ./webrunner/web_{api,lsp_driver}.bc.js ./webrunner/web_{api,lsp_driver}.bc.wasm.js
        runHook postBuild
      '';
      installPhase = ''
        runHook preInstall
        for name in web_api web_lsp_driver; do
          mkdir -p $out/$name.bc.wasm.assets
          install -m644 _build/default/webrunner/$name.bc.{js,wasm.js} $out/
          install -m644 _build/default/webrunner/$name.bc.wasm.assets/*.wasm \
            $out/$name.bc.wasm.assets/
        done
        node ${root + "/builtins.ts"} src/builtin.elpi > $out/builtins.json
        install -m644 LICENSE $out/elpi.LICENSE
        find $out -type f -exec remove-references-to -t ${ocamlPackages.ocaml} {} +
        runHook postInstall
      '';
    }
  );

  native = pkgs.stdenv.mkDerivation (
    common
    // {
      pname = "elpi";
      buildPhase = ''
        runHook preBuild
        export HOME=$TMPDIR
        dune build --profile release --root . ./elpi_REPL.exe
        runHook postBuild
      '';
      installPhase = ''
        runHook preInstall
        install -Dm755 _build/default/elpi_REPL.exe $out/bin/elpi
        cp -r tests/sources $out/tests
        runHook postInstall
      '';
      meta.license = lib.licenses.lgpl21Plus;
    }
  );
}
