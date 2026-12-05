# The JavaScript and TypeScript language packages (languages/typescript,
# the framework's docs/plan.md D27), two packages from one worker build:
#
#   packages.javascript, packages.typescript
#                            each a package directory: manifest.json, the two
#                            workers, TypeScript's compiler and language
#                            service, the declaration files, the grammar with
#                            its licences, and the examples
#   packages.typescript-workers
#                            lsp.js and run.js, the two workers bundled
#   packages.typescript-compiler
#                            the typescript npm package, unpacked
#   packages.typescript-libs libs.json: the es2023 declaration files and a
#                            minimal console and timers, no DOM
#   packages.typescript-grammars
#                            the grammars of both languages, from Shiki
#   checks.javascript-conformance, checks.typescript-conformance
#                            the conformance kit: a diagnostic, hover and
#                            completion, every example, cancellation
#   checks.javascript-examples, checks.typescript-examples
#                            the examples again, as the kit does not count
#                            them separately
#
# Two workers (the framework's docs/protocol.md §3), the same files in both packages:
#   lsp   TypeScript's language service (lib/typescript.js, loaded as a
#         script) over an in-memory host: diagnostics, hover, completion,
#         inlay hints (parameter names at literals, inferred types).
#   run   `transpileModule`, then the program runs by importing a blob: URL,
#         so the policy is `wasm`, not `eval`. Its console is the output.
# `config.json` says which language a package is: the language service
# type-checks TypeScript strictly and JavaScript not at all (`checkJs: false`),
# and the run worker declares the outputs the manifest does, `js` (the
# transpiled program) only for TypeScript.
#
# Pinned: typescript 6.0.3, the release tarball by the hash package-lock.json
# records. TypeScript 7 has no browser build or API yet (D21). Apache-2.0, with
# its third-party notices beside it. The grammars are Shiki's (MIT), taken
# from node_modules/@shikijs/langs by languages/typescript/grammar.ts.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/typescript;
  ids = [
    "javascript"
    "typescript"
  ];

  runOutput = {
    id = "run";
    title = "Output";
    triggers = [ "run" ];
    kinds = [
      "text/x-ansi"
      "application/vnd.playground.diagnostics+json"
    ];
    timeoutMs = 20000;
  };
  jsOutput = {
    id = "js";
    title = "JavaScript";
    triggers = [ "change" ];
    kinds = [
      "application/vnd.playground.code+json"
      "application/vnd.playground.diagnostics+json"
    ];
  };

  # What differs between the packages.
  languages = {
    javascript = {
      name = "JavaScript";
      description = "JavaScript with TypeScript's language service: syntax errors, hover, completion and inlay hints. The program runs in your browser.";
      aliases = [ "js" ];
      extensions = [
        ".js"
        ".mjs"
        ".cjs"
      ];
      ext = "js";
      outputs = [ runOutput ];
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
    };
    typescript = {
      name = "TypeScript";
      description = "TypeScript, type-checked by its own language service in your browser, with the transpiled JavaScript. The program runs there too.";
      aliases = [ "ts" ];
      extensions = [
        ".ts"
        ".mts"
        ".cts"
      ];
      ext = "ts";
      outputs = [
        runOutput
        jsOutput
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
    };
  };

  mkPackage =
    pkgs: id:
    let
      l = languages.${id};
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        typescript-compiler
        typescript-libs
        typescript-grammars
        typescript-workers
        ;
      source = {
        inherit (l)
          name
          description
          aliases
          extensions
          outputs
          ;
        version = "6.0.3";
        grammar = {
          scopeName = if id == "typescript" then "source.ts" else "source.js";
          path = "${id}.tmLanguage.json";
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
                  "typescript.js"
                  "libs.json"
                  "config.json"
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
                  "typescript.js"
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
            path = "examples/${e.file}.${l.ext}";
            expected = "examples/${e.file}.expected";
          }
          // lib.optionalAttrs (e ? status) { inherit (e) status; }
        ) l.examples;
        # The package's own code, TypeScript's (Apache-2.0) and the grammar (MIT).
        license = "(MIT OR Apache-2.0) AND Apache-2.0 AND MIT";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${typescript-workers}/{lsp,run}.js $out/
        cp ${typescript-compiler}/lib/typescript.js $out/
        cp ${typescript-compiler}/LICENSE.txt $out/typescript.LICENSE.txt
        cp ${typescript-compiler}/ThirdPartyNoticeText.txt $out/typescript.ThirdPartyNoticeText.txt
        cp ${typescript-libs}/libs.json $out/
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              language = id;
              inherit (l) outputs;
            }
          )
        } $out/config.json
        cp ${typescript-grammars}/${id}.tmLanguage.json $out/
        cp ${typescript-grammars}/LICENSE.grammar $out/
        cp ${root}/examples/${id}/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs { inherit id src source; };
in
{
  flake.engines = lib.genAttrs ids (id: cp.mkEngine id (pkgs: { }: mkPackage pkgs id));

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      nodejs = pkgs.nodejs_24;

      typescript = pkgs.runCommand "typescript-6.0.3" {
        src = pkgs.fetchurl {
          url = "https://registry.npmjs.org/typescript/-/typescript-6.0.3.tgz";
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

      packages = lib.genAttrs ids (id: mkPackage pkgs id);

      # The kit's probes: a diagnostic (TypeScript's types, JavaScript's
      # syntax), hover, completion and an inlay hint.
      diagnostics = {
        javascript = "let x = ;\n";
        typescript = ''const n: number = "one";'' + "\n";
      };
      conformance =
        id:
        cp.checkLanguage pkgs packages.${id} {
          invalid.text = "const x = ;\n";
          diagnostic.text = diagnostics.${id};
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
    in
    {
      packages = {
        typescript-compiler = typescript;
        typescript-libs = pkgs.runCommand "typescript-libs" { nativeBuildInputs = [ nodejs ]; } ''
          mkdir $out
          node ${sources}/languages/typescript/libs.ts ${typescript} $out/libs.json
        '';
        typescript-grammars = config.npmTask {
          name = "typescript-grammars";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/typescript/grammar.ts $TMPDIR/grammars";
          installPhase = "cp -r $TMPDIR/grammars $out";
        };
        typescript-workers = config.npmTask {
          name = "typescript-workers";
          files = [
            (lib.fileset.fileFilter (f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name) root)
          ];
          script = "node languages/typescript/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      }
      // packages;

      checks = lib.concatMapAttrs (id: _: {
        "${id}-conformance" = conformance id;
        "${id}-examples" = cp.checkLanguage pkgs packages.${id} { };
      }) packages;
    };
}
