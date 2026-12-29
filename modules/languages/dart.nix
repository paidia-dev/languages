# The Dart language package (languages/dart, docs/plan.md L52): Dart's own compiler and language
# server, compiled by that compiler to WebAssembly.
#
#   engines.dart pkgs { id ? ; name ? ; aliases ? ; libraries ? [ ]; sources ? { }; }
#                            the package directory. `libraries' is a list of packages as pub.dev has
#                            them, each a directory with its pubspec.yaml; `sources' a site's own by
#                            name, each a directory of the same form. A package that does not compile
#                            stops the build with the compiler's words
#                            (languages/dart/engine/check.ts).
#   packages.dart            that, with none
#   packages.dart-compiler   the compiler, compiled by itself (_dart/engine.nix)
#   packages.dart-server     the language server, compiled the same way
#   packages.dart-platform   Dart's libraries, compiled for the one and as text for the other
#   packages.dart-licences   the licences of the three
#   packages.dart-workers    lsp.js, run.js and program.js, bundled
#   packages.dart-grammar    the grammar, from Shiki
#   checks.dart-conformance  the conformance kit: a diagnostic, hover, completion, definition, every
#                            example, cancellation
#   checks.dart-behaviour    hidden lines, errors and their lines, what is missing here, runs apart,
#                            and the editor's own answers (languages/dart/behaviour.check.ts)
#   checks.dart-native       the programs of languages/dart/native, with input and arguments, print
#                            here what they print with nixpkgs' `dart'
#                            (languages/dart/native.check.ts)
#   checks.dart-libraries    a published package and one of a site's own, in the run and the editor;
#                            and one that does not compile
#
# Two workers (the framework's docs/protocol.md §3):
#   lsp   the language server, on the document and the libraries' sources.
#   run   the compiler, which stays; each program runs in a worker of its own, program.js, which
#         ends with the run.
#
# Both need WebAssembly's garbage collection, exceptions with `exnref' and JavaScript's string
# builtins, the variant's probes.
#
# Licences: the SDK and most packages in it are BSD-3-Clause, one Apache-2.0, two MIT; of the
# libraries one file is MIT-Wu, and one has a part that is MIT; the grammar is the Dart team's (BSD-3-Clause), packed by Shiki (MIT).
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/dart;

  engine = pkgs: pkgs.callPackage ./_dart/engine.nix { inherit root; };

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
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 60000;
    }
  ];

  probes = [
    "gc"
    "exnref"
    "js-string"
  ];

  mkEngine =
    pkgs:
    {
      id ? "dart",
      name ? "Dart",
      aliases ? [ ],
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        dart-compiler
        dart-server
        dart-platform
        dart-licences
        dart-workers
        dart-grammar
        ;
      inherit (engine pkgs) pack;
      given = map (dir: "${dir}") libraries ++ lib.mapAttrsToList (name: dir: "${name}=${dir}") sources;

      # The packages of a site, each compiled once so that one that cannot be used stops here.
      packages =
        pkgs.runCommand "playground-${id}-packages.json" { nativeBuildInputs = [ pkgs.nodejs_26 ]; }
          ''
            node ${pack}/pack.ts $out ${lib.escapeShellArgs given}
            ${lib.optionalString (given != [ ]) ''
              node ${pack}/check.ts ${dart-compiler} ${dart-platform} $out
            ''}
          '';

      source = {
        inherit
          id
          name
          aliases
          outputs
          ;
        inherit (dart-compiler) version;
        description = "Dart ${dart-compiler.version} in your browser: Dart's own compiler and language server, and programs run as WebAssembly. There are no packages from pub.dev, no Flutter, no isolates and no network; files are in memory, and gone after the run.";
        extensions = [ ".dart" ];
        grammar = {
          scopeName = "source.dart";
          path = "dart.tmLanguage.json";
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
          ];
          indentUnit = "  ";
          wordChars = "$";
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
                  "server.wasm"
                  "library.json"
                  "packages.json"
                ];
                inherit probes;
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
                  "program.js"
                  "packages.json"
                  "support.json"
                  "compiler.wasm"
                  "platform.dill"
                ];
                inherit probes;
                policy = "wasm";
              }
            ];
          }
        ];
        examples = [
          {
            name = "From COLD to WARM, a letter at a time";
            path = "examples/ladder.dart";
            expected = "examples/ladder.expected";
          }
          {
            name = "A chat in bubbles: sealed classes and patterns";
            path = "examples/chat.dart";
            expected = "examples/chat.expected";
          }
          {
            name = "A training that counts itself: streams";
            path = "examples/workout.dart";
            expected = "examples/workout.expected";
          }
          {
            name = "Input: a round of golf";
            path = "examples/input.dart";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          {
            name = "An error with its calls: the third of three";
            path = "examples/error.dart";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND BSD-3-Clause AND Apache-2.0 AND MIT AND MIT-Wu";
      };
      src = pkgs.runCommand "playground-${id}-files" { } ''
        mkdir -p $out/examples
        cp ${dart-workers}/{lsp,run,program}.js $out/
        cp ${dart-compiler}/compiler.wasm ${dart-server}/server.wasm $out/
        cp ${dart-platform}/{platform.dill,library.json,support.json} $out/
        cp ${dart-licences}/dart.LICENSES.txt $out/
        cp ${dart-grammar}/dart.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "dart" ])} $out/LICENSE.grammar
        cp ${packages} $out/packages.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      inherit id src;
      source = removeAttrs source [ "id" ];
    }
    // {
      inherit packages;
    };
in
{
  flake.engines.dart = cp.mkEngine "dart" mkEngine;

  perSystem =
    { config, pkgs, ... }:
    let
      dart = mkEngine pkgs { };
      built = engine pkgs;
    in
    {
      toolchains.dart = {
        source = "https://github.com/dart-lang/sdk";
        tag = "*";
      };

      packages = {
        inherit dart;
        dart-compiler = built.compiler;
        dart-server = built.server;
        dart-platform = built.platform;
        dart-licences = built.licences;

        dart-workers = config.npmTask {
          name = "dart-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            # A worker inside a worker, a module from a blob, and the messages that the server must not get.
            (root + "/../ended.ts")
            (root + "/../gather.ts")
            (root + "/../nested.ts")
            (root + "/../javascript/module.ts")
            (root + "/../native-server.ts")
            (root + "/../library-text.ts")
          ];
          script = "node languages/dart/build.ts ${built.version} ${built.compiler} ${built.server} $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        dart-grammar = config.npmTask {
          name = "dart-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/dart/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
      };

      checks = {
        dart-conformance = cp.checkLanguage pkgs dart {
          invalid.text = "void main() {\n  print(1\n}\n";
          diagnostic.text = "void main() {\n  final int n = 'one';\n}\n";
          hover = {
            text = "void main() {\n  print([1, 2].reversed);\n}\n";
            line = 1;
            character = 17;
            contains = "in reverse order";
          };
          completion = {
            text = "void main() {\n  print('a'.toUp);\n}\n";
            line = 1;
            character = 16;
            label = "toUpperCase()";
          };
          definition = {
            text = "/// The area.\nint area(int w, int h) => w * h;\nvoid main() => print(area(2, 3));\n";
            line = 2;
            character = 23;
            target = {
              line = 1;
              character = 4;
            };
          };
        };

        dart-behaviour = config.npmTask {
          name = "dart-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/dart/behaviour.check.ts ${dart}";
        };

        dart-native = config.npmTask {
          name = "dart-native";
          full = true;
          files = [
            (root + "/native.check.ts")
            (root + "/native")
          ];
          script = "HOME=$TMPDIR node languages/dart/native.check.ts ${dart} ${lib.getExe pkgs.dart}";
        };

        dart-libraries =
          let
            # A package of pub.dev, by its archive's hash, and one of a site's own.
            site = mkEngine pkgs {
              libraries = [
                (pkgs.fetchzip {
                  url = "https://pub.dev/api/archives/collection-1.19.1.tar.gz";
                  hash = "sha256-OIdRN+ACB+j7VrZBToyZDGz1NXZKbHhWNDF+DzcaCPw=";
                  stripRoot = false;
                })
              ];
              sources.shapes = root + "/fixtures/shapes";
            };
            refused = mkEngine pkgs { sources.broken = root + "/fixtures/broken"; };
            broken = pkgs.testers.testBuildFailure refused.packages;
          in
          config.npmTask {
            name = "dart-libraries";
            full = true;
            files = [ (root + "/libraries.check.ts") ];
            script = ''
              node languages/dart/libraries.check.ts ${site}
              grep -F 'The Dart package broken cannot be used in a playground' ${broken}/testBuildFailure.log
              grep -F "Dart library 'dart:ffi' is not available" ${broken}/testBuildFailure.log
            '';
            # For the binary cache (modules/dev/cache.nix).
            passthru.sites = [
              site
              refused
            ];
          };
      };
    };
}
