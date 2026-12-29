# The Prolog language package (languages/prolog, the framework's docs/plan.md D43):
#
#   packages.prolog           the package directory: manifest.json, the two
#                             workers, SWI-Prolog's WebAssembly build, the
#                             grammar and the examples, with their licences
#   packages.prolog-workers   lsp.js and run.js, the two workers bundled
#   packages.prolog-swipl     SWI-Prolog built to WebAssembly from its release
#                             source (_prolog/swipl.nix): swipl-web.js, .wasm
#                             and .data, which the workers load, and the
#                             licences of what they hold
#   packages.prolog-grammar   the grammar, from Shiki
#   checks.prolog-conformance the conformance kit: a diagnostic, hover and
#                             completion, every example, cancellation
#   checks.prolog-input       a stdin line and an argument reach the program, a term that
#                             contains itself, terms as trees, the end by halt, a full
#                             stack, a file that is not there
#                             (languages/prolog/input.check.ts)
#   checks.prolog-tests       a page's tests: their verdicts, an error, a loop
#                             (languages/prolog/tests.check.ts)
#   checks.prolog-libraries   a pack and a module of the site's own in a run and in
#                             the editor; a pack with a C part, and a module
#                             that does not load, stop the build
#
# `engines.prolog pkgs { libraries = [ pack ]; sources = { mine = ./mine.pl; }; }' adds libraries
# (./_libraries.nix), each as `library(…)': packs, a directory with `pack.pl' and `prolog/' as
# `pkgs.fetchFromGitHub' gives it, and module files or directories of them. They are compiled to
# `.qlf' by the package's own SWI-Prolog (languages/prolog/libraries.ts).
#
# Two workers (the framework's docs/protocol.md §3), each a fresh SWI-Prolog per request, from
# the same files:
#   lsp   consults the document with only its declarations executed:
#         diagnostics, hover and completion.
#   run   consults it for real, then answers each `?- Goal.` of the document
#         (its terms as trees after `:- use_rendering(svgtree).', docs/plan.md L145),
#         or runs the page's tests; and, on demand, the proof of the query at the cursor.
# Two, not one, so that a program that never ends restarts the runner and not
# the editor's diagnostics. Both run `runner.pl` (embedded in the scripts).
#
# Pinned: SWI-Prolog 11.0.4, its release tarball by hash (_prolog/swipl.nix,
# L26). It is upstream's single-threaded WebAssembly build: no threads, no
# SharedArrayBuffer, no JSPI, no network (D43). SWI-Prolog and its libraries
# (clpfd and the like) are BSD-2-Clause; the module also holds LibBF, PCRE2,
# zlib, utf8proc, Emscripten's runtime and musl, each with its notice. Moving it is a
# decision: edit the version and hash in _prolog/swipl.nix, and the size in
# the README.
{
  lib,
  self,
  cp,
  ...
}:
let
  root = ../../languages/prolog;

  swipl = pkgs: import ./_prolog/swipl.nix { inherit pkgs; };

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
      "text/plain"
      "application/vnd.playground.code+json"
      "application/vnd.playground.table+json"
      "image/svg+xml"
    ];
    timeoutMs = 30000;
  };

  tests = import ./_tests.nix;

  outputs = [
    runOutput
    (tests.output 30000)
    proofOutput
  ];

  # The proof of the query at the cursor (runner.pl's `proof`).
  proofOutput = {
    id = "proof";
    title = "Proof";
    triggers = [ "demand" ];
    needs = "position";
    kinds = [
      "application/vnd.playground.tree+json"
      "text/plain"
    ];
    timeoutMs = 20000;
  };

  mkPackage =
    pkgs:
    {
      libraries ? [ ],
      sources ? { },
    }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      inherit (self.packages.${system})
        prolog-workers
        prolog-swipl
        prolog-grammar
        ;
      inherit (swipl pkgs) version;
      added = import ./_libraries.nix { inherit lib pkgs; } {
        language = "prolog";
        inherit libraries sources;
        modules = "pl";
        scripts =
          map (name: root + "/${name}") [
            "libraries.ts"
            "swipl.ts"
            "runner.pl"
          ]
          ++ [ ../../languages/ended.ts ];
        arguments = [ "${prolog-swipl}" ];
      };
      source = {
        name = "Prolog";
        description = "Prolog, run by SWI-Prolog 11 on WebAssembly in your browser: write queries as ?- Goal. and see every answer. Checked as you type.";
        aliases = [ "swipl" ];
        extensions = [
          ".pl"
          ".pro"
        ];
        version = "SWI-Prolog ${version}";
        grammar = {
          scopeName = "source.prolog";
          path = "prolog.tmLanguage.json";
        };
        editor = {
          comments = {
            line = "%";
            block = [
              "/*"
              "*/"
            ];
          };
          quotes = [
            "\""
            "'"
          ];
          indentAfter = [
            ":-"
            "-->"
          ];
          indentUnit = "    ";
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
                  "swipl-web.js"
                  "swipl-web.wasm"
                  "swipl-web.data"
                ]
                ++ added.files [ ".pack" ];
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
                  "swipl-web.js"
                  "swipl-web.wasm"
                  "swipl-web.data"
                ]
                ++ added.files [ ".pack" ];
                policy = "wasm";
              }
            ];
          }
        ];
        inherit outputs;
        examples = [
          {
            name = "Who broke the vase?";
            path = "examples/vase.pl";
            expected = "examples/vase.expected";
          }
          {
            name = "A sentence with two meanings, as trees";
            path = "examples/sentence.pl";
            expected = "examples/sentence.expected";
          }
          {
            name = "Words that hide in a word";
            path = "examples/append.pl";
            expected = "examples/append.expected";
          }
          {
            name = "SEND + MORE = MONEY";
            path = "examples/puzzle.pl";
            expected = "examples/puzzle.expected";
          }
          {
            name = "A syntax error";
            path = "examples/syntax-error.pl";
            expected = "examples/syntax-error.expected";
            status = "error";
          }
          {
            name = "Two ways to write é";
            path = "examples/unicode.pl";
            expected = "examples/unicode.expected";
          }
          {
            name = "Input: Eliza, the therapist";
            path = "examples/input.pl";
            expected = "examples/input.expected";
            stdin = "examples/input.stdin";
          }
          (tests.example "pl")
        ];
        # The package's own code (MIT OR Apache-2.0), SWI-Prolog and its libraries (BSD-2-Clause, and what
        # _prolog/swipl.nix names of others in them),
        # LibBF, utf8proc, Emscripten's runtime, musl and the grammar (MIT), PCRE2 (its own
        # SPDX line), zlib (Zlib), utf8proc's Unicode data (Unicode-3.0: its notice is
        # Unicode's older data-files notice, 1991-2007, with the same permissions).
        license = "(MIT OR Apache-2.0) AND BSD-2-Clause AND MIT AND (BSD-3-Clause WITH PCRE2-exception) AND Zlib AND Unicode-3.0 AND dtoa AND Brian-Gladman-3-Clause AND BSD-3-Clause AND Beerware AND LicenseRef-Public-Domain AND SunPro";
      };
      src = pkgs.runCommand "playground-prolog-files" { } ''
        mkdir -p $out/examples
        cp ${prolog-workers}/{lsp,run}.js $out/
        cp ${prolog-swipl}/* ${(swipl pkgs).licences}/* $out/
        cp ${prolog-grammar}/prolog.tmLanguage.json $out/
        cp ${(import ./_grammar-notice.nix { inherit pkgs; } [ "prolog" ])} $out/LICENSE.grammar
        cp ${root + "/examples"}/* $out/examples/
        cp -r ${added.built}/. $out/
      '';
    in
    cp.mkLanguage pkgs {
      id = "prolog";
      inherit src source;
    }
    // {
      libraries = added.built;
    };
in
{
  flake.engines.prolog = cp.mkEngine "prolog" mkPackage;

  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      prolog = mkPackage pkgs { };
    in
    {
      toolchains.swi-prolog = {
        source = "https://www.swi-prolog.org/download/stable/src/";
        languages = [ "prolog" ];
        tag = "swipl-*.tar.gz";
      };

      packages = {
        # The files the workers load: the system image and its libraries
        # (`.data`), the runtime (`.wasm`) and its Emscripten loader, with
        # the licences of what they hold.
        prolog-swipl = (swipl pkgs).wasm;

        prolog-grammar = config.npmTask {
          name = "prolog-grammar";
          sources = config.fileSets.npm;
          files = [
            ../../languages/grammar-rules.ts
            (root + "/grammar.ts")
            (root + "/grammar-rules.ts")
          ];
          script = "node languages/prolog/grammar.ts $TMPDIR/grammar";
          installPhase = "cp -r $TMPDIR/grammar $out";
        };

        prolog-workers = config.npmTask {
          name = "prolog-workers";
          files = [
            (lib.fileset.fileFilter (
              f: (f.hasExt "ts" || f.hasExt "pl") && !lib.hasSuffix ".test.ts" f.name
            ) root)
            tests.shared
            ../../languages/chart.ts
            ../../languages/ended.ts
            ../../languages/libraries.ts
            ../../languages/own-names.ts
            ../../languages/pack.ts
            ../../languages/show.ts
          ];
          script = "node languages/prolog/build.ts $TMPDIR/workers";
          installPhase = "cp -r $TMPDIR/workers $out";
        };

        inherit prolog;
      };

      checks = {
        prolog-conformance = cp.checkLanguage pkgs prolog {
          diagnostic.text = "parent(tom, bob\n";
          definition = {
            text = "parent(tom, bob).\nchild(X, Y) :- parent(Y, X).\n";
            line = 1;
            character = 17;
            target = {
              line = 0;
              character = 0;
            };
          };
          hover = {
            text = "parent(tom, bob).\n?- parent(tom, X), atom_length(tom, N).\n";
            line = 1;
            character = 24;
            contains = "atom_length/2";
          };
          completion = {
            text = "parent(tom, bob).\nchild(X, Y) :- par\n";
            line = 1;
            character = 18;
            label = "parent";
          };
        };

        prolog-tests = tests.check config {
          id = "prolog";
          package = prolog;
        };

        prolog-input = config.npmTask {
          name = "prolog-input";
          full = true;
          files = [ (root + "/input.check.ts") ];
          script = "node languages/prolog/input.check.ts ${prolog}";
        };

        prolog-libraries = import ./_libraries-check.nix { inherit config lib pkgs; } {
          language = "prolog";
          package = self.engines.prolog pkgs {
            libraries = [
              (pkgs.fetchFromGitHub {
                owner = "mndrix";
                repo = "list_util";
                rev = "v0.13.0";
                hash = "sha256-OCEbYFYrIzciFOAvPYewnLeG0QMTvY0o8mAq6pzbp1M=";
              })
            ];
            sources.greeting = root + "/fixtures/greeting";
          };
          program = ''
            :- use_module(library(list_util)).
            :- use_module(library(greeting/polite)).
            :- take(2, [ada, bob, eve], Names), greet(Names, Text), writeln(Text).
          '';
          prints = "Good day, [ada,bob]!\n";
          hover = {
            "take(2" = "library(list_util)";
            "greet(Names" = "library(polite)";
          };
          completion = {
            ":- tak" = "take_while";
            "use_module(library(" = "greeting/polite";
          };
          missing = {
            program = ":- use_module(library(nothere)).\n";
            message = "Beside SWI-Prolog's own, this playground has library(list_util), library(greeting/polite)";
          };
          refused = [
            {
              package = self.engines.prolog pkgs { libraries = [ (root + "/fixtures/native") ]; };
              message = "native: it has a C part (twice.c), which the SWI-Prolog of a page cannot load";
            }
            {
              package = self.engines.prolog pkgs { sources.broken = root + "/fixtures/broken.pl"; };
              message = "broken: library(broken) does not load: source_sink `library(nothere)' does not exist";
            }
          ];
        };
      };
    };
}
