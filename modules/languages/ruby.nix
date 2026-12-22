# The Ruby language package (languages/ruby, docs/plan.md L33):
#
#   packages.ruby            the package directory: manifest.json, the two workers, ruby.wasm, the
#                            library bundles, the grammar and the examples, with their licences
#   packages.ruby-wasm       CRuby 4.0 for WASI with its library (_ruby/wasm.nix)
#   packages.ruby-licenses   the notices of all that is in the package (_ruby/licenses.nix)
#   packages.ruby-libraries  the library bundles: ruby-lib.json, ruby-types.json and
#                            ruby-docs.json (languages/ruby/library.ts)
#   packages.ruby-workers    lsp.js and run.js, the two workers bundled, and the grammar
#   checks.ruby-conformance  the conformance kit: diagnostics, hover, completion, every example,
#                            cancellation
#   checks.ruby-examples     the examples again, as the kit does not count them separately
#   checks.ruby-input        `gets`, ARGF and ARGV (languages/ruby/input.check.ts)
#   checks.ruby-behaviour    the standard library, what cannot work and how it says so, hidden
#                            code, deep recursion, fibers, the editor's answers
#                            (languages/ruby/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3), both on the same ruby.wasm:
#   lsp   a Ruby that stays: Prism for diagnostics, TypeProf and RBS for hover and completion
#         (languages/ruby/server.rb).
#   run   `run` (a fresh Ruby for each run), and `types`, `bytecode` and `tree`, from a Ruby that
#         stays, started at the first of them.
# Two, not one, so that a program that never ends restarts the runner and not the editor.
#
# Licences: Ruby and its gems are Ruby's licence or BSD-2-Clause (taken as the latter); TypeProf,
# repl_type_completor, Prism, minitest, libyaml and the grammar MIT; wasi-libc Apache-2.0 WITH
# LLVM-exception and MIT, with musl (MIT), cloudlibc (BSD-2-Clause) and dlmalloc (CC0-1.0) in it;
# browser_wasi_shim MIT OR Apache-2.0. Parts of Ruby's source carry other terms (its LEGAL file):
# BSD-3-Clause, BSD-4-Clause-UC, dtoa, Zlib (MD5), BSL-1.0 (JSON's numbers) and Unicode's data, and
# GPL-3.0-or-later WITH Bison-exception-2.2 for parse.c, Ruby's older parser, which Bison made: the
# exception lets a program that is no parser generator carry it under its own terms.
{
  inputs,
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/ruby;

  diagnostics = "application/vnd.playground.diagnostics+json";
  code = "application/vnd.playground.code+json";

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
        diagnostics
      ];
      timeoutMs = 20000;
    }
    {
      id = "types";
      title = "Types";
      triggers = [ "change" ];
      kinds = [
        code
        diagnostics
      ];
      timeoutMs = 120000;
    }
    {
      id = "bytecode";
      title = "Bytecode";
      triggers = [ "change" ];
      kinds = [
        code
        diagnostics
      ];
      timeoutMs = 20000;
    }
    {
      id = "tree";
      title = "Syntax tree";
      triggers = [ "change" ];
      kinds = [
        "application/vnd.playground.tree+json"
        diagnostics
      ];
      timeoutMs = 20000;
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        koka-shim
        ruby-licenses
        ruby-libraries
        ruby-wasm
        ruby-workers
        ;
      # nixpkgs' version of Ruby is a set that prints as one.
      version = toString ruby-wasm.version;
      example = name: file: {
        inherit name;
        path = "examples/${file}.rb";
        expected = "examples/${file}.expected";
      };
      source = {
        name = "Ruby";
        description = "Ruby ${lib.versions.majorMinor version} in your browser: CRuby itself, compiled to WebAssembly, with most of its standard library. Threads, Timeout, processes, the network and time zones do not exist there, and only some 450 fibers, or enumerators read with next, can be open at once.";
        aliases = [ "rb" ];
        extensions = [ ".rb" ];
        inherit version;
        grammar = {
          scopeName = "source.ruby";
          path = "ruby.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "#";
            block = [
              "=begin"
              "=end"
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
          wordChars = "@$";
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
                  "ruby.wasm"
                  "ruby-lib.json"
                  "ruby-types.json"
                  "ruby-docs.json"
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
                  "ruby.wasm"
                  "ruby-lib.json"
                  "ruby-types.json"
                  "config.json"
                ];
                policy = "wasm";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          (example "Strings, blocks and a hash" "hello")
          (example "Data and pattern matching" "shapes")
          (
            example "A class with Enumerable" "modules" // { expectedOutputs.types = "examples/modules.types"; }
          )
          (example "Lazy sequences and a fiber" "lazy")
          (example "An uncaught exception" "runtime-error" // { status = "error"; })
          (example "A syntax error" "syntax-error" // { status = "error"; })
          (example "Input and arguments" "input")
        ];
        license = "(MIT OR Apache-2.0) AND BSD-2-Clause AND BSD-3-Clause AND BSD-4-Clause-UC AND dtoa AND Zlib AND BSL-1.0 AND Unicode-3.0 AND MIT AND CC0-1.0 AND Apache-2.0 WITH LLVM-exception AND GPL-3.0-or-later WITH Bison-exception-2.2";
      };
      src = pkgs.runCommand "playground-ruby-files" { } ''
        mkdir -p $out/examples
        cp ${ruby-workers}/* ${ruby-libraries}/* $out/
        cp ${ruby-wasm}/ruby.wasm $out/
        cp ${ruby-licenses}/* $out/
        cp ${koka-shim}/LICENSE-MIT $out/browser_wasi_shim.LICENSE-MIT
        cp ${koka-shim}/LICENSE-APACHE $out/browser_wasi_shim.LICENSE-APACHE
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              inherit outputs version;
            }
          )
        } $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "ruby";
      inherit src source;
    };
in
{
  flake.engines.ruby = cp.mkEngine "ruby" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      ruby = mkPackage pkgs;
    in
    {
      packages = {
        ruby-wasm = import ./_ruby/wasm.nix {
          inherit
            inputs
            lib
            pkgs
            root
            ;
        };

        ruby-licenses = import ./_ruby/licenses.nix {
          inherit pkgs;
          inherit (config.packages) ruby-wasm;
        };

        ruby-libraries = pkgs.runCommand "ruby-libraries" { nativeBuildInputs = [ config.nodejs ]; } ''
          mkdir $out
          node ${root + "/library.ts"} ${config.packages.ruby-wasm} $out
        '';

        ruby-workers = config.npmTask {
          name = "ruby-workers";
          files = [
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "rb") && !lib.hasSuffix ".test.ts" f.name
            ) root)
          ];
          script = ''
            mkdir -p languages/ruby/node_modules/@bjorn3
            ln -s ${config.packages.koka-shim} languages/ruby/node_modules/@bjorn3/browser_wasi_shim
            node languages/ruby/build.ts $TMPDIR/workers
            node languages/ruby/grammar.ts $TMPDIR/workers
          '';
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit ruby;
      };

      checks = {
        ruby-conformance = cp.checkLanguage pkgs ruby {
          invalid.text = "x = = 1\n";
          diagnostic.text = "x = = 1\n";
          hover = {
            text = "[3, 1].sort_by { |n| -n }\n";
            line = 0;
            character = 9;
            # All a hover is sure to say while the types load: ruby-behaviour asks for the rest.
            contains = "sort_by";
          };
          completion = {
            text = "words = %w[a b]\nwords.first.upc\n";
            line = 1;
            character = 15;
            label = "upcase";
          };
        };
        ruby-examples = cp.checkLanguage pkgs ruby { };

        ruby-input = config.npmTask {
          name = "ruby-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/ruby/input.check.ts ${ruby}";
        };

        ruby-behaviour = config.npmTask {
          name = "ruby-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/ruby/behaviour.check.ts ${ruby}";
        };
      };
    };
}
