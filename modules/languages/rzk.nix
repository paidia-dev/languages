# The Rzk language package (languages/rzk; docs/plan.md L57):
#
#   packages.rzk           the package directory: manifest.json, the two workers, Rzk 0.11.6 for
#                          WebAssembly, the TextMate grammar and the examples, each part with its
#                          licence. `engines.rzk pkgs { }`.
#   packages.rzk-wasm      rzk.wasm and its glue: Rzk's checkers and its language server as one
#                          reactor (_rzk/wasm.nix)
#   packages.rzk-workers   check.js and lsp.js, the two workers bundled
#   engines.rzk pkgs { id ? ; name ? ; aliases ? ; }
#   checks.rzk-conformance the conformance kit on the package: a diagnostic, hover and completion,
#                          every example, cancellation
#   checks.rzk-examples    the three outputs, the language server and lines hidden from the reader
#                          on fixed programs (languages/rzk/verify.ts)
#   checks.rzk-upstream    the programs of Rzk's own test suite, with the verdict, the error, its
#                          place and the warnings that the suite expects (languages/rzk/upstream.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   check  serves `run' (check the file; what `#compute' answers), `goals' (what a hole needs and
#          what it may use, as the goals kind) and `diagrams' (the definitions that map from a
#          cube, drawn by Rzk). Each takes an instance of its own.
#   lsp    Rzk's own language server, one instance for each document.
#
# The symbols that a reader types by name are those of Rzk's own playground, in the same source (_symbols.nix).
# The grammar is the one of Rzk's own editor extension (rzk-lang/vscode-rzk, BSD-3-Clause). The WASI
# implementation the workers run on is browser_wasi_shim (MIT OR Apache-2.0), fetched by hash by
# modules/languages/koka.nix.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  source = lib.importJSON ../../languages/rzk/source.json;

  mkRzkEngine =
    pkgs: _:
    let
      inherit (self.packages.${pkgs.stdenv.hostPlatform.system})
        koka-shim
        rzk-grammar
        rzk-wasm
        rzk-workers
        ;
      symbols = import ./_symbols.nix { inherit pkgs; } {
        id = "rzk";
        table = "${rzk-wasm.src}/rzk-playground/src/editor/agda-input.ts";
        licence = "${rzk-wasm.src}/rzk/LICENSE";
        from = "https://github.com/rzk-lang/rzk/blob/v${source.version}/rzk-playground/src/editor/agda-input.ts";
      };
    in
    cp.mkLanguage pkgs {
      id = "rzk";
      inherit source;
      src = pkgs.runCommand "rzk-package-src" { } ''
        mkdir -p $out/examples
        cp ${rzk-workers}/{check,lsp}.js ${rzk-wasm}/rzk.wasm $out/
        cp ${rzk-wasm}/rzk.LICENSE ${rzk-wasm.licences}/* $out/
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/_rzk/wasm.nix";
            parts = [
              {
                package = rzk-wasm;
                licence = "BSD-3-Clause";
              }
              {
                name = "Each package of Hackage that THIRD-PARTY-NOTICES names";
                licence = "its licence there, and co-log-core the MPL-2.0";
                url = "https://hackage.haskell.org/package/<name>-<version>";
              }
              {
                name = "GMP 6.3.0";
                licence = "LGPL-3.0-or-later";
                url = "https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz";
              }
            ];
          }
        } $out/rzk.SOURCE.txt
        cp ${rzk-grammar}/* ${symbols}/* $out/
        cp ${koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
        cp ${../../languages/rzk/examples}/*.{rzk,expected} $out/examples/
      '';
    };
in
{
  # What flakeModules.default calls for `paidia.languages.rzk' (modules/playgrounds.nix).
  flake.engines.rzk = cp.mkEngine "rzk" mkRzkEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      rzk = self.engines.rzk pkgs { };
      grammarRev = "10a267b871dfac77f206563fc5141b4098561ad3";
    in
    {
      toolchains.rzk.source = "https://github.com/rzk-lang/rzk";
      toolchains.rzk-grammar = {
        source = "https://github.com/rzk-lang/vscode-rzk";
        languages = [ "rzk" ];
        version = grammarRev;
        branch = "main";
      };

      packages = {
        inherit rzk;
        rzk-wasm = import ./_rzk/wasm.nix { inherit inputs lib pkgs; };

        rzk-grammar =
          pkgs.runCommand "rzk-grammar"
            {
              grammar = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/rzk-lang/vscode-rzk/${grammarRev}/syntaxes/rzk.tmLanguage.json";
                hash = "sha256-ibFSuoLH/LsDzV1z6MDVkekkfI23QdGXgwlFtVa51Ao=";
              };
              licence = pkgs.fetchurl {
                url = "https://raw.githubusercontent.com/rzk-lang/vscode-rzk/${grammarRev}/LICENSE";
                hash = "sha256-/qbudx0vHFVCjtzuu7k+6iTv5Q2HktyZdGJhXBKa7hM=";
              };
            }
            ''
              mkdir $out
              cp $grammar $out/rzk.tmLanguage.json
              cp $licence $out/rzk.tmLanguage.LICENSE
            '';

        rzk-workers = config.npmTask {
          name = "rzk-workers";
          files = [
            ../../languages/rzk/source.json
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) ../../languages/rzk)
          ];
          script = ''
            mkdir -p languages/rzk/node_modules/{@bjorn3,rzk-jsffi}
            ln -s ${config.packages.koka-shim} languages/rzk/node_modules/@bjorn3/browser_wasi_shim
            cp ${config.packages.rzk-wasm}/jsffi.mjs languages/rzk/node_modules/rzk-jsffi/index.mjs
            echo '{ "name": "rzk-jsffi", "type": "module", "exports": "./index.mjs" }' \
              > languages/rzk/node_modules/rzk-jsffi/package.json
            node languages/rzk/build.ts $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        rzk-conformance = cp.checkLanguage pkgs rzk {
          diagnostic.text = "#lang rzk-1\n\n#define bad (A : U) : A → A := \\ x → A\n";
          hover = {
            text = "#lang rzk-1\n\n#define id (A : U) : A → A := \\ x → x\n";
            line = 2;
            character = 9;
            contains = "(A : U) → A → A";
          };
          completion = {
            text = "#lang rzk-1\n\n#define identity (A : U) : A → A := \\ x → x\n";
            line = 3;
            character = 0;
            label = "identity";
          };
          # Rzk's runtime gives the worker's other work a turn meanwhile.
          waits.text = "#lang rzk-1\n" + lib.strings.replicate 3000 "#check U : U\n";
        };

        rzk-examples = config.npmTask {
          name = "rzk-examples";
          full = true;
          files = [
            (../../languages/rzk + "/verify.ts")
            (../../languages/rzk + "/examples")
          ];
          script = "node languages/rzk/verify.ts ${rzk} languages/rzk/examples";
        };

        rzk-upstream = config.npmTask {
          name = "rzk-upstream";
          full = true;
          files = [ (../../languages/rzk + "/upstream.ts") ];
          script = "node languages/rzk/upstream.ts ${rzk} ${config.packages.rzk-wasm.src}/rzk/test/typecheck/cases";
        };
      };
    };
}
