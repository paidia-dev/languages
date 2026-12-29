# The ClojureScript language package (languages/clojurescript, docs/plan.md L41): ClojureScript's
# own compiler, which compiles itself, in the browser:
#
#   packages.clojurescript            the package directory: manifest.json, the two workers, the
#                                     compiler and its libraries, the grammar and the examples, with
#                                     their licences
#   packages.clojurescript-engine     the compiler and its libraries as JavaScript
#                                     (_clojurescript/engine.nix)
#   packages.clojurescript-workers    lsp.js, run.js and program.js, bundled
#   packages.clojurescript-grammar    the grammar, from Shiki
#   checks.clojurescript-conformance  the conformance kit: errors, hover, completion, definition,
#                                     every example
#   checks.clojurescript-behaviour    input, errors and their places, promises and timers, runs
#                                     apart, and an editor that runs nothing
#                                     (languages/clojurescript/behaviour.check.ts)
#   checks.clojurescript-tests        a page's tests, in `cljs.test'
#                                     (languages/clojurescript/tests.check.ts, L67)
#
# Two workers (the framework's docs/protocol.md §3) on the same files:
#   lsp   compiles the document and runs nothing of it, its macros neither: errors, warnings,
#         hover, completion, definitions.
#   run   compiles it and runs it in a worker of its own, program.js, which starts with the
#         libraries and ends with the run.
#
# A program is imported as a module from a blob: URL, not evaluated, so the policy is `plain'.
#
# Licences: ClojureScript, tools.reader and Clojure are EPL-1.0, shipped unmodified; the Closure
# library and Transit Apache-2.0; the grammar MIT.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/clojurescript;

  # A page's tests (L67).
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
        "text/plain"
        "application/vnd.playground.table+json"
        "application/vnd.playground.diagnostics+json"
      ];
      timeoutMs = 30000;
    }
    (tests.output 20000)
  ];

  mkPackage =
    pkgs:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        clojurescript-engine
        clojurescript-workers
        clojurescript-grammar
        ;
      engine = [
        "runtime.js"
        "compiler.js"
        "libraries.json"
      ];
      source = {
        name = "ClojureScript";
        description = "ClojureScript ${clojurescript-engine.version} in your browser, compiled by its own compiler. Not Clojure on the JVM: numbers are JavaScript's, with no ratios and no integers beyond 2^53, a character is a string, and there are no Java classes, threads, agents or refs (clojurescript.org/about/differences). A site cannot add libraries.";
        aliases = [ "cljs" ];
        extensions = [
          ".cljs"
          ".cljc"
        ];
        inherit (clojurescript-engine) version;
        grammar = {
          scopeName = "source.clojure";
          path = "clojure.tmLanguage.json";
        };
        editor = {
          comments.line = ";";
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
                files = [ "lsp.js" ] ++ engine;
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
                  "program.js"
                ]
                ++ engine;
                policy = "plain";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "Undo is a look back";
            path = "examples/undo.cljs";
            expected = "examples/undo.expected";
          }
          {
            name = "Miles to km, by a macro";
            path = "examples/macro.cljs";
            expected = "examples/macro.expected";
          }
          {
            name = "A race of animals, with promises";
            path = "examples/waiting.cljs";
            expected = "examples/waiting.expected";
          }
          (tests.example "cljs")
          {
            name = "Dice as players write them, from the input";
            path = "examples/input.cljs";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          {
            name = "No tuning, an error with its calls";
            path = "examples/error.cljs";
            expected = "examples/error.expected";
            status = "error";
          }
        ];
        license = "(MIT OR Apache-2.0) AND EPL-1.0 AND Apache-2.0 AND MIT";
      };
      src = pkgs.runCommand "playground-clojurescript-files" { } ''
        mkdir -p $out/examples
        cp ${clojurescript-workers}/{lsp,run,program}.js $out/
        cp ${clojurescript-engine}/{runtime.js,compiler.js,libraries.json,clojurescript.LICENSES.txt} $out/
        cp ${clojurescript-grammar}/clojure.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "clojure" ])} $out/LICENSE.grammar
        cp ${
          (import ./_source.nix { inherit pkgs; }).file {
            module = "modules/languages/_clojurescript/engine.nix";
            parts = [
              {
                name = "ClojureScript ${clojurescript-engine.version}";
                licence = "EPL-1.0";
                url = "https://github.com/clojure/clojurescript/tree/r${clojurescript-engine.version}";
              }
              {
                name = "tools.reader ${clojurescript-engine.toolsReader}";
                licence = "EPL-1.0";
                url = "https://github.com/clojure/tools.reader/tree/v${clojurescript-engine.toolsReader}";
              }
              {
                name = "Clojure ${clojurescript-engine.clojureVersion}, the macros of clojure.template";
                licence = "EPL-1.0";
                url = "https://github.com/clojure/clojure/tree/clojure-${clojurescript-engine.clojureVersion}";
              }
            ];
          }
        } $out/clojurescript.SOURCE.txt
        cp ${root}/examples/* $out/examples/
      '';
    in
    cp.mkLanguage pkgs {
      id = "clojurescript";
      inherit src source;
    };
in
{
  flake.engines.clojurescript = cp.mkEngine "clojurescript" (pkgs: { }: mkPackage pkgs);

  perSystem =
    { config, pkgs, ... }:
    let
      clojurescript = mkPackage pkgs;
    in
    {
      toolchains.clojurescript = {
        source = "https://github.com/clojure/clojurescript";
        tag = "r*";
      };

      packages = {
        inherit clojurescript;

        clojurescript-engine = pkgs.callPackage ./_clojurescript/engine.nix {
          engine = lib.fileset.toSource {
            root = root + "/engine";
            fileset = root + "/engine";
          };
        };

        clojurescript-workers = config.npmTask {
          name = "clojurescript-workers";
          files = [
            (lib.fileset.fileFilter (
              f: f.hasExt "ts" && !lib.hasSuffix ".test.ts" f.name && !lib.hasSuffix ".check.ts" f.name
            ) root)
            # What a run says at its end, its worker, how a program becomes a module, and what its console prints.
            (root + "/../ended.ts")
            (root + "/../gather.ts")
            (root + "/../nested.ts")
            tests.shared
            (root + "/../javascript/module.ts")
            (root + "/../javascript/console.ts")
            (root + "/../javascript/inspect.ts")
            (root + "/../javascript/table.ts")
          ];
          script = "node languages/clojurescript/build.ts ${config.packages.clojurescript-engine.version} $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        clojurescript-grammar = config.npmTask {
          name = "clojurescript-grammar";
          sources = config.fileSets.npm;
          files = [
            ../../languages/grammar-rules.ts
            (root + "/grammar.ts")
            (root + "/grammar-rules.ts")
          ];
          script = "node languages/clojurescript/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };
      };

      checks = {
        clojurescript-conformance = cp.checkLanguage pkgs clojurescript {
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

        clojurescript-tests = tests.check config {
          id = "clojurescript";
          package = clojurescript;
        };

        clojurescript-behaviour = config.npmTask {
          name = "clojurescript-behaviour";
          full = true;
          files = [
            (root + "/behaviour.check.ts")
            (root + "/../late-lines.check.ts")
          ];
          script = "node languages/clojurescript/behaviour.check.ts ${clojurescript}";
        };
      };
    };
}
