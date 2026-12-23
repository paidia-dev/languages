# The Abella language package (languages/abella, docs/plan.md L56):
#
#   packages.abella           the package directory: manifest.json, the worker,
#                             the prover, the specifications of Abella's own
#                             examples, the grammar, the examples, the licences
#   packages.abella-engine    Abella's library with the package's adapter,
#                             compiled to WebAssembly and to JavaScript
#   packages.abella-native    Abella's own command, for the checks
#   packages.abella-worker    worker.js, bundled
#   checks.abella-conformance the conformance kit: a diagnostic, hover,
#                             completion, every example, cancellation
#   checks.abella-examples    the examples in both variants
#   checks.abella-native      what the package says of Abella's own examples and
#                             of faulty files is what the native command says
#                             (languages/abella/native.check.ts)
#   checks.abella-steps       two documents at once, a stopped run, a command
#                             without end, a full stack, files, hidden lines
#                             (languages/abella/steps.check.ts)
#
# One worker for the editor and the outputs: the checked text of a document is
# in it, and both sides read the same states.
#
# Pinned: Abella 2.1.0.2, its release by hash (_abella/engine.nix), GPL-3.0-only.
# Both variants are its own code, compiled by wasm_of_ocaml and js_of_ocaml, as
# its own web page is: no threads, no network, no evaluated JavaScript.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/abella;

  outputs = builtins.fromJSON (builtins.readFile (root + "/outputs.json"));

  engine = pkgs: import ./_abella/engine.nix { inherit pkgs root; };

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) abella-worker;
      inherit (engine pkgs) version web licences;
      # Stepping, what is still checked, a name's detail, and the page's files.
      features = [
        "checking"
        "documentContext"
        "inspect"
        "steps"
      ];
      source = {
        name = "Abella";
        inherit version;
        description = "Abella ${version}, a proof assistant for languages with binders, in your browser: step through a proof and see its goals, the answers of Query and the theorems proved. Checked as you type.";
        aliases = [ "thm" ];
        extensions = [ ".thm" ];
        grammar = {
          scopeName = "source.abella";
          path = "abella.tmLanguage.json";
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
          wordChars = "'";
        };
        workers = [
          {
            id = "abella";
            serves = [
              "lsp"
              "outputs"
            ];
            variants = [
              {
                runtime = "wasm";
                entry = "worker.js";
                files = [
                  "worker.js"
                  "specifications.json"
                  "abella_playground.bc.wasm.js"
                  "abella_playground.bc.wasm.assets/*.wasm"
                ];
                probes = [
                  "gc"
                  "exceptions"
                  "tail-calls"
                ];
                policy = "wasm";
                inherit features;
              }
              {
                runtime = "js";
                entry = "worker.js";
                files = [
                  "worker.js"
                  "specifications.json"
                  "abella_playground.bc.js"
                ];
                policy = "wasm";
                inherit features;
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "Addition commutes";
            path = "examples/plus.thm";
            expectedOutputs.run = "examples/plus.expected";
            expectedOutputs.theorems = "examples/plus.theorems";
          }
          {
            name = "Evaluation keeps types";
            path = "examples/subject-reduction.thm";
            expectedOutputs.run = "examples/subject-reduction.expected";
          }
          {
            name = "A specification of the page's own";
            path = "examples/files.thm";
            expectedOutputs.run = "examples/files.expected";
            files = [
              {
                path = "paths.sig";
                source = "examples/paths.sig";
              }
              {
                path = "paths.mod";
                source = "examples/paths.mod";
              }
            ];
          }
          {
            name = "Infinite lists";
            path = "examples/streams.thm";
            expectedOutputs.run = "examples/streams.expected";
          }
          {
            name = "A step left out";
            path = "examples/skip.thm";
            expectedOutputs.run = "examples/skip.expected";
            expectedOutputs.theorems = "examples/skip.theorems";
          }
          {
            name = "A proof that fails";
            path = "examples/error.thm";
            expectedOutputs.run = "examples/error.expected";
            status = "error";
          }
        ];
        # The package's own code; Abella and its examples' specifications; OCaml's runtime, the
        # backends' and re (LGPL with the linking exception); yojson (BSD-3-Clause), base64 (ISC).
        license = "(MIT OR Apache-2.0) AND GPL-3.0-only AND LGPL-2.1-only WITH OCaml-LGPL-linking-exception AND LGPL-2.1-or-later WITH OCaml-LGPL-linking-exception AND BSD-3-Clause AND ISC";
      };
      src = pkgs.runCommand "playground-abella-files" { } ''
        mkdir -p $out/examples
        cp ${abella-worker}/worker.js ${root}/abella.tmLanguage.json $out/
        cp -r ${web}/. ${licences}/. $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "abella";
      inherit src source;
    };
in
{
  flake.engines.abella = cp.mkEngine "abella" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      abella = mkPackage pkgs;

      check =
        name: args:
        config.npmTask {
          inherit name;
          full = true;
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
          ];
          script = "node languages/abella/${lib.removePrefix "abella-" name}.check.ts ${abella} ${args}";
        };
    in
    {
      packages = {
        inherit abella;
        abella-engine = (engine pkgs).web;
        abella-native = (engine pkgs).native;

        abella-worker = config.npmTask {
          name = "abella-worker";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            (root + "/outputs.json")
            ../../languages/ocaml-script.ts
            ../../languages/text.ts
          ];
          script = "node languages/abella/build.ts $TMPDIR/worker";
          installPhase = "cp -r $TMPDIR/worker $out";
        };
      };

      checks = {
        abella-conformance = cp.checkLanguage pkgs abella {
          diagnostic.text = "Kind nat type.\nType z nat.\nTheorem a : z = zero.\n";
          hover = {
            text = "Theorem truth : true.\nsearch.\nShow truth.\n";
            line = 2;
            character = 7;
            contains = "Theorem truth";
          };
          completion = {
            text = "Theorem truth : true.\nsearch.\nShow tr\n";
            line = 2;
            character = 7;
            label = "truth";
          };
          documentContext = {
            text = "Specification \"own\".\nTheorem edge : {e a b}.\nsearch.\n";
            files = [
              {
                name = "own.sig";
                text = "sig own.\nkind i type.\ntype a, b i.\ntype e i -> i -> o.\n";
              }
              {
                name = "own.mod";
                text = "module own.\ne a b.\n";
              }
            ];
          };
        };
        abella-examples = cp.checkLanguage pkgs abella { };
        abella-native = check "abella-native" "${(engine pkgs).native}";
        abella-steps = check "abella-steps" "";
      };
    };
}
