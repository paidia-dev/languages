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
#                            server.js (with the WASI shim), lsp.js, run.js
#                            and worker-prelude.js, bundled, and tsc.wasm
#   packages.typescript-grammar
#                            the grammar, from Shiki, with a rule in a form
#                            that the framework compiles (L73)
#   checks.typescript-conformance
#                            the conformance kit, in both variants of the
#                            language worker: a type error, hover,
#                            completion and an inlay hint, every example,
#                            cancellation
#   checks.typescript-tests  what `check' says of a page's tests
#                            (languages/javascript/tests.check.ts, L67)
#   checks.typescript-files  the files beside the code in a run, a page's tests and the
#                            editor (languages/javascript/files.check.ts, L91)
#   checks.typescript-libraries
#                            npm packages and a module of the site's own in a
#                            run and in the editor; a package that needs
#                            Node.js, and a type error, stop the build
#
# Two workers (the framework's docs/protocol.md §3), each starting its own
# tsc.wasm, the same file in both:
#   lsp   with JSPI (`probes = [ "jspi" ]`, every browser the framework
#         measured): TypeScript's own language server, `tsc --lsp --stdio`
#         (languages/typescript/server.ts), whose standard input waits by
#         suspending; everything it offers reaches the editor. Without JSPI:
#         the API's program over the documents (languages/typescript/lsp.ts):
#         diagnostics and completion, with hover and inlay hints built from
#         the API's checker, which has neither. Both check strictly, with
#         the newest ECMAScript's declarations (inside tsc.wasm) and the
#         run's environment, no DOM.
#   run   the API's `transpileModule`, then the program runs as JavaScript's
#         does (languages/javascript/execute.ts), with its workers; the
#         page's tests (languages/javascript/check.ts); and the `js` output,
#         the transpiled program.
# The policy is `wasm`: tsc.wasm is compiled in the worker, the program
# imported from a blob: URL.
#
# Pinned, exactly and alike, as the wasm package asks: the npm packages
# `typescript-7` (an alias of `typescript` 7.1.2, which gives
# `typescript/wasm` and `typescript/sync`; the repository's `tsc` stays
# TypeScript 6's, which npm links first) and
# `@typescript/typescript-wasip1-wasm` 7.1.2 (`lib/tsc.wasm`), both
# Apache-2.0 with their notices beside them, from package-lock.json. Both
# are marked experimental upstream. The server's WASI host is
# `@bjorn3/browser_wasi_shim` 0.4.2 (MIT OR Apache-2.0, its licences beside
# it), Koka's and Agda's too, fetched by hash by modules/languages/koka.nix.
# The grammar is Shiki's (MIT).
#
# `engines.typescript pkgs { libraries = [ ./npm ]; sources = { mine = ./mine.ts; }; }' adds the npm
# packages of a lock file and modules of the site's own, bundled as ES modules when the package is
# built, with their types for the editor (./_npm-libraries.nix).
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

  tests = import ./_tests.nix;
  files = import ./_files.nix;

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.table+json"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 20000;
    }
    (tests.output 20000)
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
      name = "A castle whose doors are checked";
      file = "castle";
    }
    {
      name = "A training diary: one type for each sport";
      file = "types";
    }
    {
      name = "A type error in a recipe for bread";
      file = "type-error";
    }
    {
      name = "Try again, and wait longer each time";
      file = "async";
    }
    {
      name = "Input: can a subtitle be read in time";
      file = "input";
      stdin = "examples/input.stdin";
    }
    {
      name = "An error: an airport that is not on the list";
      file = "error";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) typescript-grammar typescript-workers;
      added =
        (import ./_npm-libraries.nix { inherit lib pkgs; }).added
          self.packages.${system}.node-modules-workers
          {
            language = id;
            inherit libraries sources;
          };
      source = {
        name = "TypeScript";
        description = "TypeScript 7 and its own language server, in your browser, with the transpiled JavaScript. The program runs there too, with workers of its own, and as in Node.js also when it has type errors; prompt reads its input, and process.argv has its arguments. It imports the files beside the code, as `./greet.ts`. A page to change (the DOM), the network and Node.js's modules do not exist there.";
        aliases = [ "ts" ];
        extensions = [
          ".ts"
          ".mts"
          ".cts"
        ];
        inherit outputs;
        readsFiles = true;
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
          quotes = [
            "\""
            "'"
            "`"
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
                entry = "server.js";
                files = [
                  "server.js"
                  "tsc.wasm"
                ]
                ++ added.files [ ".types.pack" ];
                probes = [ "jspi" ];
                policy = "wasm";
              }
              {
                runtime = "js";
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "tsc.wasm"
                ]
                ++ added.files [ ".types.pack" ];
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
                ]
                ++ added.files [ ".run.json" ]
                # What a program is checked with before its tests, not to run it.
                ++ map (path: {
                  inherit path;
                  lazy = true;
                }) (lib.remove "libraries.json" (added.files [ ".types.pack" ]));
                policy = "wasm";
              }
            ];
          }
        ];
        examples =
          map (
            e:
            {
              inherit (e) name;
              path = "examples/${e.file}.ts";
              expected = "examples/${e.file}.expected";
            }
            // lib.intersectAttrs {
              status = null;
              stdin = null;
            } e
          ) examples
          ++ [
            {
              name = "Files: who sits where at the wedding";
              path = "examples/files.ts";
              expected = "examples/files.expected";
              files = [
                {
                  path = "tables.ts";
                  source = "examples/tables.ts";
                }
                {
                  path = "guests.json";
                  source = "examples/guests.json";
                }
              ];
            }
            (tests.example "ts")
          ];
        # The package's own code; TypeScript (Apache-2.0) with Go's runtime and modules (BSD-3-Clause; xxh3
        # BSD-2-Clause) and the declarations of the DOM, made from the standards of WHATWG (CC-BY-4.0) and
        # W3C; the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT AND BSD-2-Clause AND BSD-3-Clause AND CC-BY-4.0 AND W3C-20150513";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${typescript-workers}/* $out/
        # tsc.NOTICE.txt has the terms of the specification of background synchronization, whose
        # declarations TypeScript no longer has (.claude/rules/licences.md).
        if grep -q 'interface SyncManager' $out/tsc.wasm; then
          echo "the declarations of background synchronization are back" >&2
          exit 1
        fi
        # The compiler is a Go program, and its notices name Go's licence without the text.
        tar xzOf ${pkgs.go.src} go/LICENSE > $out/go.LICENSE
        cp ${typescript-grammar}/typescript.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "typescript" ])} $out/LICENSE.grammar
        cp ${root + "/examples"}/* $out/examples/
        cp -r ${added.built}/. $out/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.${id} = cp.mkEngine id mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      package = mkPackage pkgs { };
      tsFiles = dir: lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) dir;
    in
    {
      toolchains.typescript = {
        source = "npm:typescript";
        tag = "*";
      };

      packages = {
        ${id} = package;
        typescript-grammar = config.npmTask {
          name = "typescript-grammar";
          files = [
            ../../languages/grammar-rules.ts
            (javascript + "/grammar.ts")
            (javascript + "/grammar-rules.ts")
          ];
          script = "node languages/javascript/grammar.ts $TMPDIR/grammar typescript";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
        typescript-workers = config.npmTask {
          name = "typescript-workers";
          files = [
            (tsFiles root)
            (tsFiles javascript)
            tests.shared
            ../../languages/ended.ts
            files.shared
            ../../languages/gather.ts
            ../../languages/libraries.ts
            ../../languages/native-server.ts
            ../../languages/pack.ts
          ];
          script = ''
            mkdir -p languages/typescript/node_modules/@bjorn3
            ln -s ${config.packages.koka-shim} languages/typescript/node_modules/@bjorn3/browser_wasi_shim
            node languages/javascript/build.ts $TMPDIR/workers \
              languages/typescript/{server,lsp,run}.ts languages/javascript/worker-prelude.ts
          '';
          installPhase = ''
            cp -r $TMPDIR/workers $out
            wasm=node_modules/@typescript/typescript-wasip1-wasm
            cp $wasm/lib/tsc.wasm $out/
            cp $wasm/LICENSE $out/tsc.LICENSE
            cp $wasm/NOTICE.txt $out/tsc.NOTICE.txt
            cp node_modules/typescript-7/LICENSE $out/typescript.LICENSE
            cp node_modules/typescript-7/NOTICE.txt $out/typescript.NOTICE.txt
            cp ${config.packages.koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
            cp ${config.packages.koka-shim}/LICENSE-APACHE $out/browser_wasi_shim.LICENSE-APACHE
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
          documentContext = {
            text = "import { area } from \"./shapes/round.js\";\n\nconsole.log(area(2));\n";
            files = [
              {
                name = "shapes/round.ts";
                text = "export const area = (r: number) => Math.PI * r ** 2;\n";
              }
            ];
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
          waits.text = ''
            console.log("one");
            await new Promise((done) => setTimeout(done, 100));
            console.log("two");
          '';
        };
        "${id}-files" = files.check config {
          inherit id package;
          directory = "javascript";
          arguments = ".ts";
        };
        "${id}-tests" = tests.check config {
          inherit id package;
          directory = "javascript";
          arguments = ".ts";
        };
        "${id}-libraries" = import ./_libraries-check.nix { inherit config lib pkgs; } (
          (import ./_npm-libraries.nix { inherit lib pkgs; }).case id (self.engines.${id} pkgs)
        );
      };
    };
}
