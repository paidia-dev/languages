# The JavaScript language package (languages/javascript; the framework's
# D27, docs/plan.md's L24), on TypeScript 6.0.3, the last TypeScript written in
# JavaScript. It shares no build with the TypeScript package
# (modules/languages/typescript.nix, on TypeScript 7): that package imports
# this one's run machinery (execute.ts, console.ts, inspect.ts, positions.ts,
# environment.ts, worker-prelude.ts) and its build and grammar scripts as
# sources, and bundles them itself.
#
#   packages.javascript      the package directory: manifest.json, the
#                            workers, TypeScript 6's compiler and language
#                            service, the declaration files, the grammar
#                            with its licences, and the examples
#   packages.javascript-workers
#                            lsp.js, run.js and worker-prelude.js, bundled
#   packages.javascript-compiler
#                            the typescript 6.0.3 npm package, unpacked
#   packages.javascript-libs libs.json: ECMAScript's declaration files and the
#                            run's environment (console, timers, workers),
#                            no DOM
#   packages.javascript-grammar
#                            the grammar, from Shiki, with a rule in a form
#                            that the framework compiles (L73)
#   checks.javascript-conformance
#                            the conformance kit: a syntax error, hover and
#                            completion, every example, cancellation
#   checks.javascript-tests  what `check' says of a page's tests that pass, fail,
#                            throw, never end or do not compile
#                            (languages/javascript/tests.check.ts, L67)
#   checks.javascript-files  the files beside the code in a run, a page's tests and the
#                            editor: modules, JSON, `import(…)', an error in one, two
#                            that import each other; and what the editor marks in plain
#                            JavaScript (languages/javascript/files.check.ts, L91, L118)
#   checks.javascript-libraries
#                            npm packages and a module of the site's own in a
#                            run and in the editor; a package that needs
#                            Node.js, and a type error, stop the build
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   TypeScript's language service (lib/typescript.js, loaded as a
#         script) over an in-memory host: the errors that keep a program from
#         starting, misspelt names with a fix, hover, completion, inlay hints.
#   run   `transpileModule` for the syntax errors, then the program runs by
#         importing a blob: URL, so the policy is `wasm`, not `eval`. Its
#         console is the output; the workers it starts (classic, from blob:
#         URLs) run worker-prelude.js first, print to the output, and end
#         with the run (execute.ts). `check' runs the page's tests, with
#         `node:test' and `node:assert' of our own (check.ts, assert.ts).
#
# Pinned: typescript 6.0.3, the release tarball by the hash package-lock.json
# records (the npm package `typescript`, which also gives the repository its
# `tsc`). JavaScript needs TypeScript only for its errors and its
# language service, where 7 adds nothing for eight times the download. Apache-2.0,
# with its third-party notices beside it. The grammar is Shiki's (MIT).
#
# `engines.javascript pkgs { libraries = [ ./npm ]; sources = { mine = ./mine.ts; }; }' adds the npm
# packages of a lock file and modules of the site's own, bundled as ES modules when the package is
# built, with their types for the editor (./_npm-libraries.nix).
{
  lib,
  self,
  cp,
  ...
}:
let
  id = "javascript";
  root = ../../languages/javascript;
  typescriptVersion = "6.0.3";

  runOutput = {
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
  };
  tests = import ./_tests.nix;
  files = import ./_files.nix;
  outputs = [
    runOutput
    (tests.output 20000)
  ];

  examples = [
    {
      name = "When friends around the world are awake";
      file = "friends";
    }
    {
      name = "Three taxis, asked at once";
      file = "async";
    }
    {
      name = "Input: a story with your words";
      file = "input";
      stdin = "examples/input.stdin";
    }
    {
      name = "An error: a weight that is a text";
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
      inherit (self.packages.${system})
        javascript-compiler
        javascript-libs
        javascript-grammar
        javascript-workers
        ;
      added =
        (import ./_npm-libraries.nix { inherit lib pkgs; }).added
          self.packages.${system}.node-modules-workers
          {
            language = id;
            inherit libraries sources;
          };
      source = {
        name = "JavaScript";
        description = "JavaScript with TypeScript's language service: errors that keep the program from starting, misspelt names with a quick fix, hover, completion, definitions, references, rename, signature help, inlay hints and formatting. The program runs in your browser, with workers of its own; prompt reads its input, and process.argv has its arguments. It imports the files beside the code, as `./greet.js`. A page to change (the DOM), the network and Node.js's modules do not exist there.";
        aliases = [ "js" ];
        extensions = [
          ".js"
          ".mjs"
          ".cjs"
        ];
        inherit outputs;
        readsFiles = true;
        # The language's edition is the one of the reader's browser; this is the editor's tool.
        version = "TypeScript ${typescriptVersion}";
        grammar = {
          scopeName = "source.js";
          path = "javascript.tmLanguage.json";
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
                entry = "lsp.js";
                files = [
                  "lsp.js"
                  "typescript.js"
                  "libs.json"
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
                  "typescript.js"
                ]
                ++ added.files [ ".run.json" ];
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
              path = "examples/${e.file}.js";
              expected = "examples/${e.file}.expected";
            }
            // lib.intersectAttrs {
              status = null;
              stdin = null;
            } e
          ) examples
          ++ [
            {
              name = "Files: how far it is from city to city";
              path = "examples/files.js";
              expected = "examples/files.expected";
              files = [
                {
                  path = "distance.js";
                  source = "examples/distance.js";
                }
                {
                  path = "cities.json";
                  source = "examples/cities.json";
                }
              ];
            }
            (tests.example "js")
          ];
        # The package's own code, TypeScript's (Apache-2.0) and the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${javascript-workers}/{lsp,run,worker-prelude}.js $out/
        cp ${javascript-compiler}/lib/typescript.js $out/
        cp ${javascript-compiler}/LICENSE.txt $out/typescript.LICENSE.txt
        cp ${javascript-compiler}/ThirdPartyNoticeText.txt $out/typescript.ThirdPartyNoticeText.txt
        cp ${javascript-libs}/libs.json $out/
        cp ${javascript-grammar}/javascript.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "javascript" ])} $out/LICENSE.grammar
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
    {
      config,
      pkgs,
      ...
    }:
    let
      nodejs = pkgs.nodejs_26;

      # Its package is also the browser tests' (`e2ePackages').
      withLibraries = (import ./_npm-libraries.nix { inherit lib pkgs; }).case id (
        self.engines.${id} pkgs
      );

      typescript = pkgs.runCommand "typescript-${typescriptVersion}" {
        src = pkgs.fetchurl {
          url = "https://registry.npmjs.org/typescript/-/typescript-${typescriptVersion}.tgz";
          hash = "sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw==";
        };
      } "mkdir $out && tar xzf $src --strip-components=1 -C $out";

      sources = lib.fileset.toSource {
        root = ../..;
        fileset = lib.fileset.unions (
          map (f: root + "/${f}") [
            "libs.ts"
            "environment.ts"
          ]
        );
      };

      package = mkPackage pkgs { };
    in
    {
      # The last line of TypeScript that is written in JavaScript.
      toolchains.typescript-js = {
        source = "npm:typescript";
        languages = [ "javascript" ];
        version = typescriptVersion;
        tag = "6.*";
      };

      e2ePackages = [ withLibraries.package ];

      packages = {
        ${id} = package;
        javascript-compiler = typescript;
        javascript-libs = pkgs.runCommand "javascript-libs" { nativeBuildInputs = [ nodejs ]; } ''
          mkdir $out
          node ${sources}/languages/javascript/libs.ts ${typescript} $out/libs.json
        '';
        javascript-grammar = config.npmTask {
          name = "javascript-grammar";
          files = [
            ../../languages/grammar-rules.ts
            (root + "/grammar.ts")
            (root + "/grammar-rules.ts")
          ];
          script = "node languages/javascript/grammar.ts $TMPDIR/grammar javascript";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
        javascript-workers = config.npmTask {
          name = "javascript-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
            tests.shared
            ../../languages/ended.ts
            files.shared
            ../../languages/gather.ts
            ../../languages/libraries.ts
            ../../languages/library-text.ts
            ../../languages/pack.ts
          ];
          script = ''
            node languages/javascript/build.ts $TMPDIR/workers \
              languages/javascript/{lsp,run,worker-prelude}.ts
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        # The kit's probes: a syntax error, hover, completion and an inlay hint.
        "${id}-conformance" = cp.checkLanguage pkgs package {
          invalid.text = "const x = ;\n";
          diagnostic.text = "let x = ;\n";
          hover = {
            text = ''const greeting = "hi";'' + "\nconsole.log(greeting);\n";
            line = 1;
            character = 2;
            contains = "console";
          };
          # Of the 2026 edition, as the browsers have it.
          documentContext = {
            text = "import { area } from \"./shapes/round.js\";\n\nconsole.log(area(2));\n";
            files = [
              {
                name = "shapes/round.js";
                text = "export const area = (r) => Math.PI * r ** 2;\n";
              }
            ];
          };
          completion = {
            text = "Array.from\n";
            line = 0;
            character = 10;
            label = "fromAsync";
          };
          # An inferred type.
          inlayHints = {
            text = "const xs = [1, 2];\n";
            contains = "number[]";
          };
          signatureHelp = {
            text = "function greet(name, times) {}\ngreet(\"a\", 2);\n";
            line = 1;
            character = 11;
            contains = "greet(name: any, times: any)";
          };
          definition = {
            text = "function greet(name) {}\ngreet(\"a\");\n";
            line = 1;
            character = 2;
            target = {
              line = 0;
              character = 9;
            };
          };
          waits.text = ''
            console.log("one");
            await new Promise((done) => setTimeout(done, 100));
            console.log("two");
          '';
        };
        "${id}-tests" = tests.check config { inherit id package; };
        "${id}-files" = files.check config { inherit id package; };
        "${id}-libraries" = import ./_libraries-check.nix { inherit config lib pkgs; } withLibraries;
      };
    };
}
