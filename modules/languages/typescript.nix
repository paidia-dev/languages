# The TypeScript language package (languages/typescript; the framework's
# D27, docs/plan.md's L24), on TypeScript 7.1.2's official WebAssembly build. It
# shares no build with the JavaScript package (modules/languages/javascript.nix,
# on TypeScript 6): it reads that package's run machinery and its build and
# grammar scripts as sources (languages/javascript), and bundles them itself.
#
#   packages.typescript      the package directory: manifest.json, the
#                            workers, tsc.wasm with its licences, the grammar
#                            with its licences, and the examples
#   packages.typescript-workers
#                            lsp.js, run.js and worker-prelude.js, bundled
#                            with TypeScript 7's API, and tsc.wasm
#   packages.typescript-grammar
#                            the grammar, from Shiki
#   checks.typescript-conformance
#                            the conformance kit: a type error, hover,
#                            completion and an inlay hint, every example,
#                            cancellation
#   checks.typescript-examples
#                            the examples again, as the kit does not count
#                            them separately
#
# Two workers (the framework's docs/protocol.md §3), each with its own
# tsc.wasm reactor (languages/typescript/tsc.ts), the same file in both:
#   lsp   the API's program over the documents, checked strictly with the
#         newest ECMAScript's declarations (inside tsc.wasm) and the run's
#         environment: diagnostics, completion (the API's language service),
#         hover and inlay hints (built from the API's checker, which has
#         neither).
#   run   the API's `transpileModule`, then the program runs as JavaScript's
#         does (languages/javascript/execute.ts), with its workers; also the
#         `js` output, the transpiled program.
# The policy is `wasm`: tsc.wasm is compiled in the worker, the program
# imported from a blob: URL.
#
# Pinned, exactly and alike, as the wasm package asks: the npm packages
# `typescript-7` (an alias of `typescript` 7.1.2, which gives
# `typescript/wasm` and `typescript/sync`; the repository's `tsc` stays
# TypeScript 6's, which npm links first) and
# `@typescript/typescript-wasip1-wasm` 7.1.2 (`lib/tsc.wasm`), both
# Apache-2.0 with their notices beside them, from package-lock.json. Both
# are marked experimental upstream. The grammar is Shiki's (MIT).
{
  lib,
  self,
  cp,
  ...
}:
let
  id = "typescript";
  root = ../../languages/typescript;
  javascript = ../../languages/javascript;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 20000;
    }
    {
      id = "js";
      title = "JavaScript";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "application/vnd.playground.diagnostics+json"
      ];
    }
  ];

  examples = [
    {
      name = "Hello, world";
      file = "hello";
    }
    {
      name = "An async function";
      file = "async";
    }
    {
      name = "An error";
      file = "error";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) typescript-grammar typescript-workers;
      source = {
        name = "TypeScript";
        description = "TypeScript 7, type-checked in your browser, with the transpiled JavaScript. The program runs there too, with workers of its own.";
        aliases = [ "ts" ];
        extensions = [
          ".ts"
          ".mts"
          ".cts"
        ];
        inherit outputs;
        version = "7.1.2";
        grammar = {
          scopeName = "source.ts";
          path = "typescript.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "//";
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
        };
        workers = [
          {
            id = "lsp";
            serves = [ "lsp" ];
            variants = [
              {
                runtime = "js";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "tsc.wasm"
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
                runtime = "js";
                entry = "run.js";
                files = [
                  "run.js"
                  "worker-prelude.js"
                  "tsc.wasm"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          e:
          {
            inherit (e) name;
            path = "examples/${e.file}.ts";
            expected = "examples/${e.file}.expected";
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
        ) examples;
        # The package's own code, TypeScript's (Apache-2.0) and the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${typescript-workers}/* $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${typescript-grammar}/typescript.tmLanguage.json $out/
        cp ${typescript-grammar}/LICENSE.grammar $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; };
in
{
  flake.engines.${id} = cp.mkEngine id (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs;
      tsFiles = dir: lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) dir;
    in
    {
      packages = {
        ${id} = package;
        typescript-grammar = config.npmTask {
          name = "typescript-grammar";
          files = [ (javascript + "/grammar.ts") ];
          script = "node languages/javascript/grammar.ts $TMPDIR/grammar typescript";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
        typescript-workers = config.npmTask {
          name = "typescript-workers";
          files = [
            (tsFiles root)
            (tsFiles javascript)
          ];
          script = ''
            node languages/javascript/build.ts $TMPDIR/workers \
              languages/typescript/{lsp,run}.ts languages/javascript/worker-prelude.ts
          '';
          installPhase = ''
            cp -r $TMPDIR/workers $out
            wasm=node_modules/@typescript/typescript-wasip1-wasm
            cp $wasm/lib/tsc.wasm $out/
            cp $wasm/LICENSE $out/tsc.LICENSE
            cp $wasm/NOTICE.txt $out/tsc.NOTICE.txt
            cp node_modules/typescript-7/LICENSE $out/typescript.LICENSE
            cp node_modules/typescript-7/NOTICE.txt $out/typescript.NOTICE.txt
          '';
        };
      };

      checks = {
        # The kit's probes: a type error, hover, completion and an inlay hint.
        "${id}-conformance" = cp.checkLanguage pkgs package {
          invalid.text = "const x = ;\n";
          diagnostic.text = ''const n: number = "one";'' + "\n";
          hover = {
            text = ''const greeting = "hi";'' + "\nconsole.log(greeting);\n";
            line = 1;
            character = 2;
            contains = "console";
          };
          completion = {
            text = "console.log(1);\n";
            line = 0;
            character = 8;
            label = "log";
          };
          # An inferred type.
          inlayHints = {
            text = "const xs = [1, 2];\n";
            contains = "number[]";
          };
        };
        "${id}-examples" = cp.checkLanguage pkgs package { };
      };
    };
}
