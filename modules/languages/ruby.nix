# The Ruby language package (languages/ruby, docs/plan.md L33):
#
#   packages.ruby            the package directory: manifest.json, the two workers, ruby.wasm, the
#                            library bundles, the grammar and the examples, with their licences
#   packages.ruby-wasm       CRuby 4.1 for WASI with its library (_ruby/wasm.nix)
#   packages.ruby-licenses   the notices of all that is in the package (_ruby/licenses.nix)
#   packages.ruby-libraries  the library bundles: ruby-lib.json, ruby-types.json and
#                            ruby-docs.json (languages/ruby/library.ts)
#   packages.ruby-workers    lsp.js and run.js, the two workers bundled, and the grammar
#   checks.ruby-conformance  the conformance kit: diagnostics, hover, completion, every example,
#                            cancellation
#   checks.ruby-input        `gets`, ARGF and ARGV (languages/ruby/input.check.ts)
#   checks.ruby-tests        a page's tests: their verdicts, an exception, a loop
#                            (languages/ruby/tests.check.ts)
#   checks.ruby-behaviour    the standard library, what cannot work and how it says so, hidden
#                            code, deep recursion, fibers, the steps of a run, the editor's
#                            answers
#                            (languages/ruby/behaviour.check.ts)
#   checks.ruby-libraries    the gem `rainbow' and a file of the site's own in a run and in the
#                            editor; a gem with a C part, and a file that needs one, stop the build
#                            (./_libraries-check.nix)
#
# `engines.ruby pkgs { libraries = [ "rainbow" ]; sources = { mine = ./mine; }; }' adds libraries
# (./_libraries.nix, docs/plan.md L61, L62), which `require' finds: names in nixpkgs'
# `rubyPackages_4_1', gems like them (`pkgs.buildRubyGem'), or sources with a gemspec; and files or
# directories of Ruby. Each is two files of the package's, `libraries/<name>.pack' with what a
# program loads and the signatures the editor knows it from, and `libraries/<name>.json'
# (languages/ruby/site.ts). nixpkgs' Ruby of the same release writes the signatures.
#
# Two workers (the framework's docs/protocol.md §3), both on the same ruby.wasm:
#   lsp   a Ruby that stays: Prism for diagnostics, TypeProf and RBS for hover and completion
#         (languages/ruby/server.rb).
#   run   `run`, `steps` and `check` (a fresh Ruby for each), and `types`, `bytecode` and `tree`, from a Ruby
#         that stays, started at the first of them.
# Two, not one, so that a program that never ends restarts the runner and not the editor.
#
# Licences: Ruby and its gems are Ruby's licence or BSD-2-Clause (taken as the latter); TypeProf,
# repl_type_completor, Prism, minitest, libyaml and the grammar MIT, with xxHash (BSD-2-Clause) in
# Prism; wasi-libc Apache-2.0 WITH LLVM-exception and MIT, with musl (MIT), cloudlibc (BSD-2-Clause)
# and dlmalloc (CC0-1.0) in it. Parts of Ruby's source carry other terms (its LEGAL file):
# BSD-3-Clause, dtoa, Zlib (MD5), BSL-1.0 (JSON's numbers) and Unicode's data, and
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

  tests = import ./_tests.nix;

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
      id = "steps";
      title = "Steps";
      triggers = [ "demand" ];
      takes = [
        "stdin"
        "argv"
      ];
      kinds = [
        "text/x-ansi"
        "text/plain"
        "application/vnd.playground.state+json"
        "application/vnd.playground.trace+json"
      ];
      timeoutMs = 20000;
    }
    (tests.output 20000)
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
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      ruby = import ./_ruby/ruby.nix { inherit pkgs; };
      inherit (self.packages.${system})
        ruby-licenses
        ruby-libraries
        ruby-wasm
        ruby-workers
        ;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = "ruby";
        inherit libraries sources;
        set = ruby.gems;
        setName = "pkgs.rubyPackages_4_1";
        # nixpkgs' name of a gem starts with that of its Ruby.
        describe =
          library:
          {
            name = library.gemName or library.pname or "${library}";
            path = "${library}";
          }
          // lib.optionalAttrs (library ? version) { inherit (library) version; };
        needs = library: lib.filter (needed: needed ? gemName) (library.propagatedBuildInputs or [ ]);
        modules = "rb";
        scripts = [
          ../../languages/wasi.ts
        ]
        ++ map (name: root + "/${name}") [
          "libraries.ts"
          "engine.ts"
          "server.ts"
          "site.ts"
          "run.rb"
          "place.rb"
          "server.rb"
          "gemspec.rb"
          "signatures.rb"
        ];
        arguments = [
          "${ruby-wasm}/ruby.wasm"
          "${ruby-libraries}"
          "${ruby}/bin/ruby"
        ];
      };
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
          quotes = [
            "\""
            "'"
          ];
          indentAfter = [
            "then"
            "do"
            "|"
            "else"
            "begin"
            "rescue"
            "ensure"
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
                ]
                ++ added.files [
                  ".json"
                  ".pack"
                ];
                policy = "wasm";
              }
            ];
          }
          {
            id = "run";
            serves = [ "outputs" ];
            # The same worker twice: where the browser can suspend a program (JSPI), it asks the
            # reader for a line; elsewhere the page says that it cannot.
            variants =
              let
                variant = {
                  runtime = "wasm";
                  entry = "run.js";
                  files = [
                    "run.js"
                    "ruby.wasm"
                    "ruby-lib.json"
                    "ruby-types.json"
                    "config.json"
                  ]
                  ++ added.files [
                    ".json"
                    ".pack"
                  ];
                  policy = "wasm";
                };
              in
              [
                (
                  variant
                  // {
                    probes = [ "jspi" ];
                    features = [ "input" ];
                  }
                )
                variant
              ];
          }
        ];
        inherit outputs;
        examples = [
          (example "Strings, blocks and a hash" "hello")
          (example "Data and pattern matching" "shapes")
          (
            example "A class with Enumerable" "modules"
            // {
              expected = {
                run = "examples/modules.expected";
                types = "examples/modules.types";
              };
            }
          )
          (example "Lazy sequences and a fiber" "lazy")
          (example "An uncaught exception" "runtime-error" // { status = "error"; })
          (example "A syntax error" "syntax-error" // { status = "error"; })
          (
            example "Input and arguments" "input"
            // {
              stdin = "examples/input.stdin";
            }
          )
          (tests.example "rb")
        ];
        license = "(MIT OR Apache-2.0) AND BSD-2-Clause AND BSD-3-Clause AND dtoa AND Zlib AND BSL-1.0 AND Unicode-3.0 AND MIT AND CC0-1.0 AND Apache-2.0 WITH LLVM-exception AND GPL-3.0-or-later WITH Bison-exception-2.2 AND SunPro";
      };
      src = pkgs.runCommand "playground-ruby-files" { } ''
        mkdir -p $out/examples
        cp ${ruby-workers}/* ${ruby-libraries}/* $out/
        cp ${ruby-wasm}/ruby.wasm $out/
        cp ${ruby-licenses}/* $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "ruby" ])} $out/LICENSE.grammar
        cp ${
          pkgs.writeText "config.json" (
            builtins.toJSON {
              inherit version;
            }
          )
        } $out/config.json
        cp ${root}/examples/* $out/examples/
        cp -r ${added.built}/. $out/
      '';
    in
    cp.mkLanguage pkgs {
      id = "ruby";
      inherit src source;
    }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.ruby = cp.mkEngine "ruby" mkPackage;

  perSystem =
    { config, pkgs, ... }:
    let
      ruby = mkPackage pkgs { };
    in
    {
      toolchains.ruby.source = "https://github.com/ruby/ruby";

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
            tests.shared
            ../../languages/ended.ts
            ../../languages/frames.ts
            ../../languages/last-run.ts
            ../../languages/libraries.ts
            ../../languages/pack.ts
            ../../languages/show.ts
            ../../languages/trace.ts
            ../../languages/wasi.ts
          ];
          script = ''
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
          definition = {
            text = "def double(n) = 2 * n\nputs double(2)\n";
            line = 1;
            character = 7;
            target = {
              line = 0;
              character = 4;
            };
          };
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

        ruby-libraries = import ./_libraries-check.nix { inherit config lib pkgs; } {
          language = "ruby";
          package = self.engines.ruby pkgs {
            libraries = [ "rainbow" ];
            sources.greeting = root + "/fixtures/greeting";
          };
          program = ''
            require "rainbow"
            require "greeting/polite"
            Rainbow.enabled = true
            greeted = Rainbow(Greeting.hello("Ada"))
            p greeted.red
            puts Greeting.everyone
          '';
          prints = ''
            "\e[31mGood day, Ada!\e[0m"
            Good day, everyone!
          '';
          hover = {
            "hello(" = "Greeting.hello: (untyped name) -> String\n\nGreets someone by name.";
            "Rainbow(" = "Rainbow::Presenter";
          };
          completion = {
            "puts Greeting.eve" = "everyone";
            "p greeted.r" = "red";
            "greeted = Rainb" = "Rainbow";
            "require \"greeting/" = "polite";
          };
          missing = {
            program = "require 'nothere'\n";
            message = "This playground has rainbow, greeting/polite, besides Ruby's standard library.";
          };
          refused = [
            {
              package = self.engines.ruby pkgs { libraries = [ "redcarpet" ]; };
              message = "redcarpet: it has a C part (ext/redcarpet/extconf.rb), which the Ruby of a page cannot load";
            }
            {
              package = self.engines.ruby pkgs { sources.broken = root + "/fixtures/broken.rb"; };
              message = "broken: `require \"broken\"` fails: cannot load such file -- socket";
            }
          ];
        };

        ruby-input = config.npmTask {
          name = "ruby-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/ruby/input.check.ts ${ruby}";
        };

        ruby-tests = tests.check config {
          id = "ruby";
          package = ruby;
        };

        ruby-behaviour = config.npmTask {
          name = "ruby-behaviour";
          full = true;
          files = [
            (root + "/behaviour.check.ts")
            ../../languages/late-lines.check.ts
            ../../languages/trace.ts
          ];
          script = "node languages/ruby/behaviour.check.ts ${ruby}";
        };
      };
    };
}
