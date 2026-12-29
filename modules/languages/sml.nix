# The Standard ML language package (languages/sml, the framework's docs/plan.md D46):
#
#   packages.sml           a package directory: manifest.json, the two workers,
#                          SOSML, the grammar and the examples
#   packages.sml-workers   lsp.js and run.js, the two workers bundled
#   packages.sml-interpreter
#                          the @sosml/interpreter npm package, unpacked
#   checks.sml-conformance the conformance kit: a diagnostic, hover and
#                          completion, every example, cancellation
#   checks.sml-behaviour   what the kit does not ask (languages/sml/
#                          behaviour.check.ts): the Basis library, reals, the
#                          places and words of errors, a runaway recursion
#
# Two workers (the framework's docs/protocol.md §3), both loading SOSML as a script:
#   lsp   diagnostics, hover and completion: SOSML elaborates the program
#         (parse and type check) and never evaluates it.
#   run   the `run` output (the program evaluated declaration by declaration)
#         and `types` (what each declaration binds). SOSML interprets in plain
#         JavaScript and evaluates none, so the policy is `wasm`, not `eval`.
# Two so that a program that never ends costs a restart of the runner and not
# of the editor's diagnostics.
#
# Pinned: @sosml/interpreter 1.6.11, the release tarball by its npm integrity
# hash (the upstream's last release, August 2023), GPL-3.0, with its licence
# beside it. It is fetched here and not added to package.json: the workers load
# the built script, no npm script imports it. Its file is as released: what
# this package does otherwise replaces methods of its classes when a worker
# loads it (languages/sml/engine.ts), and languages/sml/basis.ts adds to its
# Basis library. The grammar is this repository's
# own (languages/sml/sml.tmLanguage.json): Shiki has no Standard ML grammar.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/sml;
  version = "1.6.11";

  outputs = [
    {
      id = "run";
      title = "Output";
      triggers = [ "run" ];
      takes = [ "stdin" ];
      kinds = [
        "text/x-ansi"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 20000;
    }
    {
      id = "types";
      title = "Types";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.code+json"
        "application/vnd.playground.diagnostics+json"
      ];
    }
  ];

  examples = [
    {
      name = "A tiny compiler";
      file = "compiler";
    }
    {
      name = "The changes of church bells";
      file = "bells";
    }
    {
      name = "How a file gets smaller";
      file = "huffman";
    }
    {
      name = "A word hidden in a poem, from the input";
      file = "input";
      stdin = "examples/input.stdin";
    }
    {
      name = "A number in a text, a type error";
      file = "error";
      status = "error";
    }
    {
      name = "A floor that is not there, an exception";
      file = "exception";
      status = "error";
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) sml-interpreter sml-workers;
      source = {
        name = "Standard ML";
        description = "Standard ML, interpreted by SOSML in your browser: each declaration's bindings and types as a toplevel prints them, with errors, hover (types) and completion. An int has 31 bits (13! raises Overflow), and of the Basis library there are Array, Bool, Char, Int, List, ListPair, Math, Option, Real, String, StringCvt, TextIO (the standard input and output, no files), Vector and Word, each without its rarer functions.";
        inherit outputs;
        version = "SOSML ${version}";
        aliases = [ "standard-ml" ];
        extensions = [
          ".sml"
          ".sig"
        ];
        grammar = {
          scopeName = "source.sml";
          path = "sml.tmLanguage.json";
        };
        editor = {
          comments.block = [
            "(*"
            "*)"
          ];
          indentAfter = [
            "="
            "=>"
            "let"
            "in"
            "of"
            "struct"
            "sig"
            "then"
            "else"
            "local"
          ];
          indentUnit = "  ";
          wordChars = "'";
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
                  "sosml.js"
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
                  "sosml.js"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        examples = map (
          e:
          removeAttrs e [ "file" ]
          // {
            path = "examples/${e.file}.sml";
            expected = "examples/${e.file}.expected";
          }
        ) examples;
        # The package's own code and grammar, and SOSML (GPL-3.0).
        license = "(MIT OR Apache-2.0) AND GPL-3.0-only";
      };
      src = pkgs.runCommand "playground-sml-files" { } ''
        mkdir -p $out/examples
        cp ${sml-workers}/{lsp,run}.js $out/
        cp ${sml-interpreter}/build/interpreter.min.js $out/sosml.js
        cp ${sml-interpreter}/LICENSE $out/sosml.LICENSE.txt
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/sml.nix";
            parts = [
              {
                name = "SOSML ${version}, commit 5097638";
                licence = "GPL-3.0-only";
                url = "https://github.com/SOSML/SOSML/tree/5097638";
              }
            ];
          }
        } $out/sosml.SOURCE.txt
        cp ${root}/sml.tmLanguage.json $out/
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "sml";
      inherit src source;
    };
in
{
  flake.engines.sml = cp.mkEngine "sml" (pkgs: { }: mkPackage pkgs);

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      package = mkPackage pkgs;
    in
    {
      toolchains.sosml = {
        source = "npm:@sosml/interpreter";
        languages = [ "sml" ];
        tag = "*";
      };

      packages = {
        sml = package;
        sml-interpreter = pkgs.runCommand "sosml-${version}" {
          src = pkgs.fetchurl {
            url = "https://registry.npmjs.org/@sosml/interpreter/-/interpreter-${version}.tgz";
            hash = "sha512-Up65lcEVLMg7BchcS53OI3FMTLB30PCvZp5wYRMCXOvcdo0LfmE0xQguOrAFPmHYmH3jDLD8Dfj3KnBrOABz4g==";
          };
        } "mkdir $out && tar xzf $src --strip-components=1 -C $out";
        sml-workers = config.npmTask {
          name = "sml-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            ../../languages/ended.ts
          ];
          script = "node languages/sml/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };
      };

      checks = {
        sml-behaviour = config.npmTask {
          name = "sml-behaviour";
          full = true;
          files = [
            (root + "/behaviour.check.ts")
            ../../languages/_dotnet/check.ts
          ];
          script = "node languages/sml/behaviour.check.ts ${package}";
        };
        sml-conformance = cp.checkLanguage pkgs package {
          invalid.text = "val x = ;\n";
          diagnostic.text = ''val x : int = "one";'' + "\n";
          definition = {
            text = "fun even 0 = true | even n = odd (n - 1)\nand odd 0 = false | odd n = even (n - 1)\nval y = odd 4\n";
            line = 2;
            character = 9;
            target = {
              line = 1;
              character = 4;
            };
          };
          hover = {
            text = "fun double n = n * 2\nval y = double 4\n";
            line = 1;
            character = 10;
            contains = "int -> int";
          };
          completion = {
            text = "val n = List.l\n";
            line = 0;
            character = 14;
            label = "length";
          };
        };
      };
    };
}
