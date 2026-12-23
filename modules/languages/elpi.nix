# The Elpi language package (languages/elpi, docs/plan.md L56):
#
#   packages.elpi            the package directory: manifest.json, the two
#                            workers, Elpi and its language server, the
#                            grammar, the examples, the licences
#   packages.elpi-engine     Elpi's web runner compiled to WebAssembly and to
#                            JavaScript, and what its builtins are documented
#                            to do
#   packages.elpi-native     Elpi's own command, for the checks
#   packages.elpi-workers    lsp.js and run.js, bundled
#   checks.elpi-conformance  the conformance kit: a diagnostic, hover,
#                            completion, every example, cancellation
#   checks.elpi-examples     the examples in both variants
#   checks.elpi-native       what the package says of the programs of Elpi's
#                            own test suite, and of ours with long lists, is
#                            what the native command says
#                            (languages/elpi/native.check.ts)
#   checks.elpi-behaviour    two documents at once, a stopped run, input,
#                            files, hidden lines, what a browser does not have,
#                            each way a run ends
#                            (languages/elpi/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   elpi-lsp, Elpi's own language server.
#   run   Elpi, a new instance for each run.
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics.
#
# Pinned: Elpi 4.1.3, its release by hash (_elpi/engine.nix),
# LGPL-2.1-or-later; the grammar is the one of its VS Code extension, elpi-lang
# 0.5.0 (MIT), by hash. Both variants are Elpi's own web runner, compiled by
# wasm_of_ocaml and js_of_ocaml: no threads, no network, no evaluated
# JavaScript.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/elpi;

  outputs = builtins.fromJSON (builtins.readFile (root + "/outputs.json"));

  engine = pkgs: import ./_elpi/engine.nix { inherit pkgs root; };

  # The grammar of Elpi's VS Code extension.
  elpiLang =
    pkgs: path: hash:
    pkgs.fetchurl {
      url = "https://raw.githubusercontent.com/LPCIC/elpi-lang/ba448feae450137f79c9dad50b605a8d357e2273/${path}";
      inherit hash;
    };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) elpi-workers;
      inherit (engine pkgs) version web licences;
      source = {
        name = "Elpi";
        inherit version;
        description = "Elpi ${version}, a λProlog with constraints, in your browser: run a program's main, or ask queries, written as comments (% ?- goal.), and see the answers. Types are checked as you type by its own language server.";
        aliases = [ ];
        extensions = [ ".elpi" ];
        grammar = {
          scopeName = "source.elpi";
          path = "elpi.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "%";
            block = [
              "/*"
              "*/"
            ];
          };
          brackets = [
            [
              "{"
              "}"
            ]
            [
              "["
              "]"
            ]
            [
              "("
              ")"
            ]
          ];
          indentUnit = "  ";
          wordChars = ".-'!?>";
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "wasm";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "builtins.json"
                  "web_lsp_driver.bc.wasm.js"
                  "web_lsp_driver.bc.wasm.assets/*.wasm"
                ];
                probes = [
                  "gc"
                  "exceptions"
                  "tail-calls"
                ];
                policy = "wasm";
              }
              {
                runtime = "js";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "builtins.json"
                  "web_lsp_driver.bc.js"
                ];
                policy = "wasm";
              }
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            variants = [
              {
                runtime = "wasm";
                entry = "run.js";
                files = [
                  "run.js"
                  "web_api.bc.wasm.js"
                  "web_api.bc.wasm.assets/*.wasm"
                ];
                probes = [
                  "gc"
                  "exceptions"
                  "tail-calls"
                ];
                policy = "wasm";
                features = [ "documentContext" ];
              }
              {
                runtime = "js";
                entry = "run.js";
                files = [
                  "run.js"
                  "web_api.bc.js"
                ];
                policy = "wasm";
                features = [ "documentContext" ];
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "Types for the lambda calculus";
            path = "examples/types.elpi";
            expectedOutputs.run = "examples/types.expected";
          }
          {
            name = "Goals that wait";
            path = "examples/constraints.elpi";
            expectedOutputs.run = "examples/constraints.expected";
          }
          {
            name = "Files beside the code";
            path = "examples/files.elpi";
            expectedOutputs.run = "examples/files.expected";
            files = [
              {
                path = "family.elpi";
                source = "examples/family.elpi";
              }
              {
                path = "title.txt";
                source = "examples/title.txt";
              }
            ];
          }
          {
            name = "Arguments and input";
            path = "examples/input.elpi";
            expectedOutputs.run = "examples/input.expected";
          }
          {
            name = "A type error";
            path = "examples/error.elpi";
            expectedOutputs.run = "examples/error.expected";
            status = "error";
          }
        ];
        # The package's own code; Elpi, and the libraries with it: OCaml's runtime, the backends',
        # menhirLib, stdlib-shims and re (LGPL, most with the linking exception), yojson
        # (BSD-3-Clause), lsp and uutf (ISC), ppx_deriving, atdgen, findlib and the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND LGPL-2.1-or-later AND LGPL-2.1-only WITH OCaml-LGPL-linking-exception AND LGPL-2.1-or-later WITH OCaml-LGPL-linking-exception AND LGPL-2.0-only WITH OCaml-LGPL-linking-exception AND BSD-3-Clause AND ISC AND MIT";
      };
      src = pkgs.runCommand "playground-elpi-files" { } ''
        mkdir -p $out/examples
        cp ${elpi-workers}/{lsp,run}.js $out/
        cp -r ${web}/. ${licences}/. $out/
        cp ${
          elpiLang pkgs "syntaxes/elpi.tmLanguage.json" "sha256-kfDJCaeBCl3JQjs0z/lNOnO+iE7G/ruTjEQUw4W+ZvA="
        } \
          $out/elpi.tmLanguage.json
        cp ${elpiLang pkgs "LICENSE" "sha256-2jG1Wo0GtNQTRjuoIoUgmpjQPcsGjyhSn2DZZINPlEI="} \
          $out/elpi-lang.LICENSE
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "elpi";
      inherit src source;
    };
in
{
  flake.engines.elpi = cp.mkEngine "elpi" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      elpi = mkPackage pkgs;
      sources = lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root;

      check =
        name: args:
        config.npmTask {
          inherit name;
          full = true;
          files = [ sources ];
          script = "node languages/elpi/${lib.removePrefix "elpi-" name}.check.ts ${elpi} ${args}";
        };
    in
    {
      packages = {
        inherit elpi;
        elpi-engine = (engine pkgs).web;
        elpi-native = (engine pkgs).native;

        elpi-workers = config.npmTask {
          name = "elpi-workers";
          files = [
            sources
            (root + "/outputs.json")
            ../../languages/ocaml-script.ts
            ../../languages/text.ts
          ];
          script = "node languages/elpi/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        elpi-conformance = cp.checkLanguage pkgs elpi {
          diagnostic.text = "pred age i:string, o:int.\nage \"Ada\" \"36\".\n";
          hover = {
            text = "main :- std.append [1] [2] L, print L.\n";
            line = 0;
            character = 14;
            contains = "list int";
          };
          completion = {
            text = "main :- std.app\n";
            line = 0;
            character = 15;
            label = "std.append";
          };
        };
        elpi-examples = cp.checkLanguage pkgs elpi { };
        elpi-native = check "elpi-native" "${(engine pkgs).native}";
        elpi-behaviour = check "elpi-behaviour" "";
      };
    };
}
