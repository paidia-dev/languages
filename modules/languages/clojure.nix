# The Clojure language package (languages/clojure, docs/plan.md L41): SCI, the Small Clojure
# Interpreter of Babashka, compiled to JavaScript:
#
#   packages.clojure            the package directory: manifest.json, the two workers, SCI, the
#                               grammar and the examples, with their licences
#   packages.clojure-sci        sci.js (_clojure/sci.nix)
#   packages.clojure-workers    lsp.js and run.js, the two workers bundled
#   packages.clojure-grammar    the grammar, from Shiki
#   checks.clojure-conformance  the conformance kit: errors, hover, completion, definition, every
#                               example
#   checks.clojure-behaviour    the reader's input, an error with its calls, and an editor that runs
#                               nothing (languages/clojure/behaviour.check.ts)
#
# Two workers (the framework's docs/protocol.md §3) on the same script:
#   lsp   reads and resolves the document and never runs it: errors, hover, completion,
#         definitions.
#   run   runs it, in a fresh SCI per run.
#
# Neither compiles WebAssembly nor evaluates JavaScript, so the policy is `plain'.
#
# SCI is Clojure on a JavaScript host: its language and core library are ClojureScript's where the
# host shows. It is not the JVM's Clojure, and the description says so.
#
# Licences: SCI, its parser, Clojure's and ClojureScript's libraries and sci.configs are EPL-1.0,
# shipped unmodified; the Closure library Apache-2.0; the grammar MIT.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/clojure;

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
        "text/plain"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 20000;
    }
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system}) clojure-sci clojure-workers clojure-grammar;
      source = {
        name = "Clojure";
        description = "Clojure in your browser, run by SCI ${clojure-sci.version}, Babashka's interpreter, on JavaScript: most of the language and its core library, not the JVM's Clojure, so no Java classes and JavaScript's numbers.";
        aliases = [
          "clj"
          "sci"
        ];
        extensions = [
          ".clj"
          ".cljc"
        ];
        inherit (clojure-sci) version;
        grammar = {
          scopeName = "source.clojure";
          path = "clojure.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
          brackets = [
            [
              "("
              ")"
            ]
            [
              "["
              "]"
            ]
            [
              "{"
              "}"
            ]
          ];
          indentUnit = "  ";
          # `swap!', `str/join', `->>', `*in*', `odd?', `inc'', `:key'
          wordChars = "-!*/><=?+.:'&%$";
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
                  "sci.js"
                ];
                policy = "plain";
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
                  "sci.js"
                  "config.json"
                ];
                policy = "plain";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "Words counted";
            path = "examples/words.clj";
            expected = "examples/words.expected";
          }
          {
            name = "A macro, and a protocol";
            path = "examples/macro.clj";
            expected = "examples/macro.expected";
          }
          {
            name = "Tests";
            path = "examples/tests.clj";
            expected = "examples/tests.expected";
          }
          {
            name = "Input and arguments";
            path = "examples/input.clj";
            expected = "examples/input.expected";
          }
          {
            name = "An error with its calls";
            path = "examples/error.clj";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND EPL-1.0 AND Apache-2.0 AND MIT";
      };
      src = pkgs.runCommand "playground-clojure-files" { } ''
        mkdir -p $out/examples
        cp ${clojure-workers}/{lsp,run}.js $out/
        cp ${clojure-sci}/{sci.js,sci.LICENSES.txt} $out/
        cp ${clojure-grammar}/{clojure.tmLanguage.json,LICENSE.grammar} $out/
        cp ${pkgs.writeText "config.json" (builtins.toJSON { inherit outputs; })} $out/config.json
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "clojure";
      inherit src source;
    };
in
{
  flake.engines.clojure = cp.mkEngine "clojure" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      clojure = mkPackage pkgs;
    in
    {
      packages = {
        inherit clojure;

        clojure-sci = pkgs.callPackage ./_clojure/sci.nix {
          engine = lib.fileset.toSource {
            root = root + "/engine";
            fileset = root + "/engine";
          };
        };

        clojure-workers = config.npmTask {
          name = "clojure-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
          ];
          script = "node languages/clojure/build.ts ${config.packages.clojure-sci.version} $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        clojure-grammar = config.npmTask {
          name = "clojure-grammar";
          sources = config.fileSets.npm;
          files = [ (root + "/grammar.ts") ];
          script = "node languages/clojure/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
      };

      checks = {
        clojure-conformance = cp.checkLanguage pkgs clojure {
          invalid.text = "(println (inc 1)\n";
          diagnostic.text = "(defn twice [x] (* 2 y))\n";
          hover = {
            text = "(map inc [1 2])\n";
            line = 0;
            character = 2;
            contains = "lazy sequence";
          };
          completion = {
            text = "(ns a (:require [clojure.string :as str]))\n(str/up\n";
            line = 1;
            character = 7;
            label = "str/upper-case";
          };
          definition = {
            text = "(defn area \"The area.\" [w h] (* w h))\n(area 2 3)\n";
            line = 1;
            character = 3;
            target = {
              line = 0;
              character = 6;
            };
          };
        };

        clojure-behaviour = config.npmTask {
          name = "clojure-behaviour";
          full = true;
          files = [ (root + "/behaviour.check.ts") ];
          script = "node languages/clojure/behaviour.check.ts ${clojure}";
        };
      };
    };
}
